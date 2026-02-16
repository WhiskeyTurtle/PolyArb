import { bestAsk } from "@polyarb/strategy-core";
import type { TradeIntent } from "@polyarb/strategy-core";
import { correlationId, sum } from "@polyarb/utils";
import type { RunnableStrategy, StrategyDependencies } from "./types.js";

export interface BasketStrategyOptions {
  includePlaceholderOutcomes: boolean;
}

export class MultiOutcomeBasketStrategy implements RunnableStrategy {
  public readonly name = "basket" as const;

  private readonly deps: StrategyDependencies;

  private readonly options: BasketStrategyOptions;

  private readonly persisted = new Map<string, number>();

  public constructor(deps: StrategyDependencies, options: BasketStrategyOptions) {
    this.deps = deps;
    this.options = options;
  }

  public async evaluate(nowMs: number): Promise<TradeIntent[]> {
    const intents: TradeIntent[] = [];
    const markets = this.deps.data.getMarkets().filter((market) => market.active && !market.closed && market.acceptingOrders);

    const byEvent = new Map<string, typeof markets>();
    for (const market of markets) {
      const bucket = byEvent.get(market.eventId) ?? [];
      bucket.push(market);
      byEvent.set(market.eventId, bucket);
    }

    for (const [eventId, eventMarkets] of byEvent.entries()) {
      if (eventMarkets.length < 2) {
        continue;
      }

      const selected: Array<{
        marketId: string;
        conditionId: string;
        tokenId: string;
        askPrice: number;
        askSize: number;
      }> = [];

      for (const market of eventMarkets) {
        const yesToken = market.outcomes.find((token) => token.outcome.trim().toLowerCase() === "yes");
        if (!yesToken) {
          continue;
        }
        if (!this.options.includePlaceholderOutcomes && yesToken.isPlaceholder) {
          continue;
        }

        const book = this.deps.data.getBooks([yesToken.tokenId]).get(yesToken.tokenId);
        if (!book) {
          continue;
        }

        const ask = bestAsk(book);
        if (!ask) {
          continue;
        }

        selected.push({
          marketId: market.marketId,
          conditionId: market.conditionId,
          tokenId: yesToken.tokenId,
          askPrice: ask.price,
          askSize: ask.size,
        });
      }

      if (selected.length < 2) {
        continue;
      }

      const size = Math.min(this.deps.config.defaultSize, ...selected.map((entry) => entry.askSize));
      if (size < this.deps.config.minDepth) {
        continue;
      }

      const fees = await Promise.all(
        selected.map((entry) => this.deps.feeModel.estimateFee(entry.tokenId, "BUY", entry.askPrice, size)),
      );

      const cost = sum(selected.map((entry) => entry.askPrice));
      const feeCost = sum(fees);
      const totalCost = cost + feeCost + this.deps.config.slippageBuffer + this.deps.config.latencyBuffer;
      const edge = 1 - totalCost;

      if (edge < this.deps.config.minEdge) {
        this.persisted.delete(eventId);
        continue;
      }

      const seen = (this.persisted.get(eventId) ?? 0) + 1;
      this.persisted.set(eventId, seen);
      if (seen < this.deps.config.persistenceTicks) {
        continue;
      }

      const intentId = `basket-${correlationId()}`;
      intents.push({
        intentId,
        strategy: this.name,
        correlationId: correlationId(),
        createdAtMs: nowMs,
        eventId,
        marketIds: selected.map((entry) => entry.marketId),
        minExpectedEdge: this.deps.config.minEdge,
        expectedNetCost: totalCost * size,
        payoutCoverage: size,
        maxDecisionLatencyMs: this.deps.config.maxDecisionLatencyMs,
        maxSlippageTicks: this.deps.config.maxSlippageTicks,
        legs: selected.map((entry, idx) => ({
          tokenId: entry.tokenId,
          side: "BUY" as const,
          price: entry.askPrice,
          size,
          tif: "FOK" as const,
          expectedCost: entry.askPrice * size + fees[idx],
          marketId: entry.marketId,
          conditionId: entry.conditionId,
        })),
        metadata: {
          pattern: "sum_yes_lt_one",
          edge,
          legCount: selected.length,
          includePlaceholderOutcomes: this.options.includePlaceholderOutcomes,
        },
      });

      this.persisted.set(eventId, 0);
    }

    return intents;
  }
}
