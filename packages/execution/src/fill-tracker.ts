import type { FillUpdate } from "@polyarb/strategy-core";
import type { OrderStateUpdate } from "./types.js";

interface TrackedOrder {
  expectedSize: number;
  filledSize: number;
  status: string;
}

export class FillTracker {
  private readonly orders = new Map<string, TrackedOrder>();

  public track(orderId: string, expectedSize: number): void {
    this.orders.set(orderId, {
      expectedSize,
      filledSize: 0,
      status: "submitted",
    });
  }

  public onFill(fill: FillUpdate): void {
    const tracked = this.orders.get(fill.orderId);
    if (!tracked) {
      return;
    }
    tracked.filledSize += fill.size;
    tracked.status = tracked.filledSize >= tracked.expectedSize * 0.999 ? "filled" : "partial";
  }

  public onOrderStatus(update: OrderStateUpdate): void {
    const tracked = this.orders.get(update.orderId);
    if (!tracked) {
      return;
    }

    tracked.status = update.status;
  }

  public snapshot(): Array<{ orderId: string; expectedSize: number; filledSize: number; status: string }> {
    return [...this.orders.entries()].map(([orderId, state]) => ({
      orderId,
      ...state,
    }));
  }

  public completed(): boolean {
    for (const state of this.orders.values()) {
      if (state.status === "filled" || state.status === "matched") {
        continue;
      }
      if (state.filledSize >= state.expectedSize * 0.999) {
        continue;
      }
      if (state.status === "canceled" || state.status === "rejected") {
        return true;
      }
      return false;
    }
    return true;
  }

  public partial(): boolean {
    const states = [...this.orders.values()];
    const filled = states.filter((state) => state.filledSize >= state.expectedSize * 0.999).length;
    return filled > 0 && filled < states.length;
  }

  public filledCount(): number {
    return [...this.orders.values()].filter((state) => state.filledSize > 0).length;
  }
}
