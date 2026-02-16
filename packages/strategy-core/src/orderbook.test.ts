import { describe, expect, it } from "vitest";
import {
  availableAtOrBetterAsk,
  availableAtOrBetterBid,
  bestAsk,
  bestBid,
  vwapAtSize,
  type OrderBookSnapshot,
} from "./index.js";

const sampleBook: OrderBookSnapshot = {
  tokenId: "token-a",
  bids: [
    { price: 0.49, size: 10 },
    { price: 0.48, size: 20 },
  ],
  asks: [
    { price: 0.51, size: 7 },
    { price: 0.52, size: 12 },
  ],
  updatedAtMs: Date.now(),
};

describe("orderbook helpers", () => {
  it("returns best bid/ask", () => {
    expect(bestBid(sampleBook)?.price).toBe(0.49);
    expect(bestAsk(sampleBook)?.price).toBe(0.51);
  });

  it("computes available depth at or better prices", () => {
    expect(availableAtOrBetterAsk(sampleBook, 0.51)).toBe(7);
    expect(availableAtOrBetterBid(sampleBook, 0.48)).toBe(30);
  });

  it("computes vwap at requested size", () => {
    const result = vwapAtSize(sampleBook.asks, 10);
    expect(result.filledSize).toBe(10);
    expect(result.averagePrice).toBeCloseTo(0.513, 3);
  });
});
