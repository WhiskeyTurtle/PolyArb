import type { FillUpdate, PositionSnapshot } from "@polyarb/strategy-core";
import type { TradingRepository } from "./repository.js";

interface TokenPosition {
  quantity: number;
  avgEntry: number;
  realizedPnl: number;
}

export class PositionService {
  private readonly repo: TradingRepository;

  private readonly positions = new Map<string, TokenPosition>();

  public constructor(repo: TradingRepository) {
    this.repo = repo;
    for (const row of this.repo.listPositions()) {
      this.positions.set(row.tokenId, {
        quantity: row.quantity,
        avgEntry: row.avgEntry,
        realizedPnl: row.realizedPnl,
      });
    }
  }

  public applyFill(fill: FillUpdate, fee = 0): void {
    const existing = this.positions.get(fill.tokenId) ?? {
      quantity: 0,
      avgEntry: 0,
      realizedPnl: 0,
    };

    const signedSize = fill.side === "BUY" ? fill.size : -fill.size;
    let quantity = existing.quantity;
    let avgEntry = existing.avgEntry;
    let realized = existing.realizedPnl;

    if (quantity === 0 || Math.sign(quantity) === Math.sign(signedSize)) {
      const newAbs = Math.abs(quantity + signedSize);
      const totalCost = Math.abs(quantity) * avgEntry + Math.abs(signedSize) * fill.price;
      avgEntry = newAbs > 0 ? totalCost / newAbs : 0;
      quantity += signedSize;
    } else {
      const closing = Math.min(Math.abs(quantity), Math.abs(signedSize));
      const pnlPerUnit = quantity > 0 ? fill.price - avgEntry : avgEntry - fill.price;
      realized += closing * pnlPerUnit;
      quantity += signedSize;
      if (quantity === 0) {
        avgEntry = 0;
      }
    }

    realized -= fee;

    this.positions.set(fill.tokenId, { quantity, avgEntry, realizedPnl: realized });
    this.repo.upsertPosition(fill.tokenId, quantity, avgEntry, realized);
  }

  public markToMarket(bestExitPrice: (tokenId: string, quantity: number) => number): {
    realized: number;
    unrealized: number;
    equity: number;
  } {
    let realized = 0;
    let unrealized = 0;

    for (const [tokenId, position] of this.positions.entries()) {
      realized += position.realizedPnl;
      if (position.quantity === 0) {
        continue;
      }

      const exit = bestExitPrice(tokenId, position.quantity);
      const pnlPerUnit = position.quantity > 0 ? exit - position.avgEntry : position.avgEntry - exit;
      unrealized += Math.abs(position.quantity) * pnlPerUnit;
    }

    const equity = realized + unrealized;
    this.repo.savePnlSnapshot(realized, unrealized, equity);
    return { realized, unrealized, equity };
  }

  public snapshots(bestExitPrice: (tokenId: string, quantity: number) => number): PositionSnapshot[] {
    return [...this.positions.entries()].map(([tokenId, position]) => {
      const exit = bestExitPrice(tokenId, position.quantity);
      const pnlPerUnit = position.quantity > 0 ? exit - position.avgEntry : position.avgEntry - exit;
      return {
        tokenId,
        quantity: position.quantity,
        averageEntryPrice: position.avgEntry,
        realizedPnl: position.realizedPnl,
        unrealizedPnl: Math.abs(position.quantity) * pnlPerUnit,
      };
    });
  }

  public netExposureByToken(): Record<string, number> {
    return Object.fromEntries([...this.positions.entries()].map(([tokenId, p]) => [tokenId, p.quantity]));
  }
}
