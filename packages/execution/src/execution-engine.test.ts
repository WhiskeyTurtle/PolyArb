import { describe, expect, it } from "vitest";
import { ExecutionEngine } from "./execution-engine.js";
import { OrderBookStore } from "@polyarb/data";
import type { TradeIntent } from "@polyarb/strategy-core";

class StubClient {
  public placed: Array<{ tokenId: string; side: "BUY" | "SELL"; price: number; size: number }> = [];

  public async placeOrder(leg: { tokenId: string; side: "BUY" | "SELL"; price: number; size: number }) {
    this.placed.push(leg);
    return {
      orderId: `order-${this.placed.length}`,
      status: "submitted",
      raw: leg,
    };
  }

  public async placeOrdersBatch(legs: Array<{ tokenId: string; side: "BUY" | "SELL"; price: number; size: number }>) {
    return Promise.all(legs.map((leg) => this.placeOrder(leg)));
  }

  public async cancelAll() {
    return;
  }

  public async cancelOrder() {
    return { success: true, raw: {} };
  }

  public async getOrderBook() {
    throw new Error("not used");
  }

  public async getFeeRateBps() {
    return 0;
  }

  public async fetchRecentFills() {
    return [];
  }

  public async fetchEvents() {
    return [];
  }

  public async fetchMarketByCondition() {
    return {};
  }

  public getUserApiCreds() {
    return undefined;
  }

  public init() {
    return Promise.resolve();
  }

  public isLive() {
    return true;
  }
}

describe("execution engine", () => {
  it("triggers unwind after timeout/partial incident", async () => {
    const client = new StubClient();
    const orderbooks = new OrderBookStore();
    orderbooks.upsert({
      tokenId: "t-yes",
      bids: [{ price: 0.45, size: 10 }],
      asks: [{ price: 0.46, size: 10 }],
      updatedAtMs: Date.now(),
    });

    let partialCount = 0;

    const engine = new ExecutionEngine(
      {
        mode: "live",
        intentTimeoutMs: 25,
        unwindTimeoutMs: 100,
        preferBatchSubmission: false,
        slippageTicksCap: 2,
      },
      {
        client: client as any,
        repo: {
          recordIntent: () => undefined,
          recordOrder: () => undefined,
          recordFill: () => undefined,
          updateOrderStatus: () => undefined,
          openOrdersByToken: () => ({}),
        } as any,
        orderbooks,
        positions: {
          applyFill: () => undefined,
        } as any,
        risk: {
          preTradeCheck: () => ({ ok: true }),
          onPartialIncident: () => {
            partialCount += 1;
          },
        } as any,
        metrics: {
          partialIncidents: { inc: () => undefined },
          intentsExecuted: { inc: () => undefined },
        } as any,
        logger: {
          info: () => undefined,
          warn: () => undefined,
          error: () => undefined,
        },
        getRiskSnapshot: () => ({
          capital: 1000,
          totalExposure: 0,
          marketExposure: {},
          eventExposure: {},
          openOrdersByToken: {},
          netDirectionalByEvent: {},
        }),
      },
    );

    const intent: TradeIntent = {
      intentId: "intent-1",
      strategy: "parity",
      correlationId: "corr-1",
      createdAtMs: Date.now(),
      eventId: "event-1",
      marketIds: ["market-1"],
      minExpectedEdge: 0.01,
      expectedNetCost: 0.9,
      payoutCoverage: 1,
      maxDecisionLatencyMs: 100,
      maxSlippageTicks: 2,
      legs: [
        {
          tokenId: "t-yes",
          side: "BUY",
          price: 0.46,
          size: 5,
          tif: "FOK",
          expectedCost: 2.3,
          marketId: "market-1",
        },
      ],
    };

    const result = await engine.executeIntent(intent);

    expect(result.success).toBe(false);
    expect(result.unwindApplied).toBe(true);
    expect(partialCount).toBe(1);
    expect(client.placed.filter((order) => order.side === "SELL").length).toBeGreaterThan(0);
  });
});
