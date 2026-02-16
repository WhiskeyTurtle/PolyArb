import { bestBid } from "@polyarb/strategy-core";
import type { TradeIntent, FillUpdate } from "@polyarb/strategy-core";
import type { TradingClient } from "@polyarb/polymarket-client";
import type { OrderBookStore, PositionService, TradingRepository } from "@polyarb/data";
import type { RiskEngine, RiskSnapshot } from "@polyarb/risk";
import type { TraderMetrics } from "@polyarb/monitoring";
import { sleep } from "@polyarb/utils";
import { FillTracker } from "./fill-tracker.js";
import type {
  ActiveIntentState,
  ExecutionConfig,
  ExecutionResult,
  FillHandler,
  OrderStateUpdate,
} from "./types.js";

interface ExecutionDependencies {
  client: TradingClient;
  repo: TradingRepository;
  orderbooks: OrderBookStore;
  positions: PositionService;
  risk: RiskEngine;
  metrics: TraderMetrics;
  logger: {
    info: (obj: unknown, msg?: string) => void;
    warn: (obj: unknown, msg?: string) => void;
    error: (obj: unknown, msg?: string) => void;
  };
  getRiskSnapshot: () => RiskSnapshot;
}

export class ExecutionEngine implements FillHandler {
  private readonly config: ExecutionConfig;

  private readonly deps: ExecutionDependencies;

  private readonly trackers = new Map<string, FillTracker>();

  private readonly orderToIntent = new Map<string, string>();

  private readonly activeIntents = new Map<string, ActiveIntentState>();

  public constructor(config: ExecutionConfig, deps: ExecutionDependencies) {
    this.config = config;
    this.deps = deps;
  }

  public onFill(fill: FillUpdate): void {
    const intentId = this.orderToIntent.get(fill.orderId);
    if (!intentId) {
      return;
    }

    const tracker = this.trackers.get(intentId);
    if (tracker) {
      tracker.onFill(fill);
    }

    this.deps.positions.applyFill(fill, 0);
    this.deps.repo.recordFill({
      ...fill,
      intentId,
      fee: 0,
    });
    this.deps.repo.updateOrderStatus(fill.orderId, fill.status, fill);
  }

  public onOrderStatus(update: OrderStateUpdate): void {
    const intentId = this.orderToIntent.get(update.orderId);
    if (!intentId) {
      return;
    }

    const tracker = this.trackers.get(intentId);
    if (tracker) {
      tracker.onOrderStatus(update);
    }
    this.deps.repo.updateOrderStatus(update.orderId, update.status, update.raw);
  }

  public async executeIntent(intent: TradeIntent): Promise<ExecutionResult> {
    const decision = this.deps.risk.preTradeCheck(intent, this.deps.getRiskSnapshot());
    if (!decision.ok) {
      return {
        intentId: intent.intentId,
        success: false,
        partial: false,
        orderIds: [],
        filledLegs: 0,
        unwindApplied: false,
        error: `risk_rejected:${decision.reason}`,
      };
    }

    this.deps.repo.recordIntent(intent);

    const tracker = new FillTracker();
    this.trackers.set(intent.intentId, tracker);

    const orderResults = await this.submitIntentOrders(intent);
    const orderIds = orderResults.map((result) => result.orderId);

    for (let i = 0; i < intent.legs.length; i += 1) {
      const leg = intent.legs[i];
      const orderId = orderIds[i];
      this.orderToIntent.set(orderId, intent.intentId);
      tracker.track(orderId, leg.size);
      this.deps.repo.recordOrder({
        orderId,
        intentId: intent.intentId,
        correlationId: intent.correlationId,
        tokenId: leg.tokenId,
        side: leg.side,
        limitPrice: leg.price,
        size: leg.size,
        status: orderResults[i].status,
        mode: this.config.mode,
        raw: orderResults[i].raw,
      });
    }

    this.activeIntents.set(intent.intentId, {
      intent,
      orderIds,
      createdAtMs: Date.now(),
    });

    if (this.config.mode === "dryrun") {
      for (let i = 0; i < orderIds.length; i += 1) {
        const leg = intent.legs[i];
        this.onFill({
          orderId: orderIds[i],
          tokenId: leg.tokenId,
          side: leg.side,
          price: leg.price,
          size: leg.size,
          status: "matched",
          intentId: intent.intentId,
          correlationId: intent.correlationId,
          timestampMs: Date.now(),
        });
      }
    }

    const completed = await this.waitForCompletion(intent.intentId, this.config.intentTimeoutMs);
    const partial = tracker.partial();

    let unwindApplied = false;
    if (!completed || partial) {
      this.deps.metrics.partialIncidents.inc({ strategy: intent.strategy });
      this.deps.risk.onPartialIncident();
      unwindApplied = true;
      await this.unwindIntent(intent);
    }

    const finalFilledLegs = tracker.filledCount();
    const success = completed && !partial;

    this.deps.metrics.intentsExecuted.inc({
      strategy: intent.strategy,
      result: success ? "success" : partial ? "partial" : "timeout",
    });

    this.activeIntents.delete(intent.intentId);
    this.trackers.delete(intent.intentId);

    return {
      intentId: intent.intentId,
      success,
      partial,
      orderIds,
      filledLegs: finalFilledLegs,
      unwindApplied,
      error: success ? undefined : partial ? "partial_fill" : "timeout",
    };
  }

  private async submitIntentOrders(intent: TradeIntent): Promise<Array<{ orderId: string; status: string; raw: unknown }>> {
    if (this.config.preferBatchSubmission && intent.legs.length > 1) {
      try {
        return await this.deps.client.placeOrdersBatch(intent.legs, intent.correlationId);
      } catch (error) {
        this.deps.logger.warn({ err: error, intentId: intent.intentId }, "batch submission failed; falling back to sequential");
      }
    }

    return Promise.all(intent.legs.map((leg) => this.deps.client.placeOrder(leg, intent.correlationId)));
  }

  private async waitForCompletion(intentId: string, timeoutMs: number): Promise<boolean> {
    const tracker = this.trackers.get(intentId);
    if (!tracker) {
      return false;
    }

    const started = Date.now();
    while (Date.now() - started <= timeoutMs) {
      if (tracker.completed()) {
        return true;
      }
      await sleep(50);
    }

    return tracker.completed();
  }

  private async unwindIntent(intent: TradeIntent): Promise<void> {
    for (const leg of intent.legs) {
      if (leg.side !== "BUY") {
        continue;
      }

      const book = this.deps.orderbooks.get(leg.tokenId);
      const bid = bestBid(book);
      if (!bid) {
        continue;
      }

      const unwindPrice = bid.price;
      const unwindSize = leg.size;
      try {
        await this.deps.client.placeOrder(
          {
            tokenId: leg.tokenId,
            side: "SELL",
            price: unwindPrice,
            size: unwindSize,
            tif: "FAK",
            expectedCost: unwindPrice * unwindSize,
            marketId: leg.marketId,
            conditionId: leg.conditionId,
          },
          intent.correlationId,
        );
      } catch (error) {
        this.deps.logger.error(
          {
            err: error,
            tokenId: leg.tokenId,
            intentId: intent.intentId,
          },
          "failed to unwind leg",
        );
      }
    }
  }

  public async cancelAll(): Promise<void> {
    await this.deps.client.cancelAll();
  }
}
