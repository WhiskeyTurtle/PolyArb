import { StrictEventEmitter } from "@polyarb/utils";
import type { OrderBookSnapshot } from "@polyarb/strategy-core";

interface OrderBookEvents {
  update: [OrderBookSnapshot];
}

export class OrderBookStore extends StrictEventEmitter<OrderBookEvents> {
  private readonly books = new Map<string, OrderBookSnapshot>();

  public upsert(snapshot: OrderBookSnapshot): void {
    this.books.set(snapshot.tokenId, snapshot);
    this.emit("update", snapshot);
  }

  public get(tokenId: string): OrderBookSnapshot | undefined {
    return this.books.get(tokenId);
  }

  public getMany(tokenIds: string[]): OrderBookSnapshot[] {
    return tokenIds.map((tokenId) => this.books.get(tokenId)).filter((book): book is OrderBookSnapshot => Boolean(book));
  }

  public latestUpdateMs(): number {
    let latest = 0;
    for (const book of this.books.values()) {
      latest = Math.max(latest, book.updatedAtMs);
    }
    return latest;
  }
}
