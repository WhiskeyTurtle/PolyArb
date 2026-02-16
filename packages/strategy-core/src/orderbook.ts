import type { OrderBookLevel, OrderBookSnapshot } from "./types.js";

export const sortDescending = (levels: OrderBookLevel[]): OrderBookLevel[] =>
  [...levels].sort((a, b) => b.price - a.price);

export const sortAscending = (levels: OrderBookLevel[]): OrderBookLevel[] =>
  [...levels].sort((a, b) => a.price - b.price);

export const bestBid = (book?: OrderBookSnapshot): OrderBookLevel | undefined => {
  if (!book || book.bids.length === 0) {
    return undefined;
  }
  return sortDescending(book.bids)[0];
};

export const bestAsk = (book?: OrderBookSnapshot): OrderBookLevel | undefined => {
  if (!book || book.asks.length === 0) {
    return undefined;
  }
  return sortAscending(book.asks)[0];
};

export const availableAtOrBetterAsk = (book: OrderBookSnapshot, maxPrice: number): number =>
  book.asks
    .filter((level) => level.price <= maxPrice)
    .reduce((acc, level) => acc + level.size, 0);

export const availableAtOrBetterBid = (book: OrderBookSnapshot, minPrice: number): number =>
  book.bids
    .filter((level) => level.price >= minPrice)
    .reduce((acc, level) => acc + level.size, 0);

export const vwapAtSize = (
  levels: OrderBookLevel[],
  requestedSize: number,
): { averagePrice: number; filledSize: number } => {
  if (requestedSize <= 0) {
    return { averagePrice: 0, filledSize: 0 };
  }

  let remaining = requestedSize;
  let notional = 0;
  let filled = 0;

  for (const level of levels) {
    if (remaining <= 0) {
      break;
    }
    const size = Math.min(level.size, remaining);
    notional += size * level.price;
    filled += size;
    remaining -= size;
  }

  if (filled <= 0) {
    return { averagePrice: 0, filledSize: 0 };
  }

  return { averagePrice: notional / filled, filledSize: filled };
};

export const isStale = (book: OrderBookSnapshot, maxAgeMs: number, nowMs: number): boolean =>
  nowMs - book.updatedAtMs > maxAgeMs;
