import type { TradeIntent, FillUpdate, MarketDefinition, EventDefinition } from "@polyarb/strategy-core";
import { correlationId } from "@polyarb/utils";
import type { SqliteDb } from "./schema.js";

interface RiskEventRecord {
  atMs: number;
  severity: string;
  reason: string;
  metadata?: Record<string, string | number | boolean>;
}

export class TradingRepository {
  private readonly db: SqliteDb;

  public constructor(db: SqliteDb) {
    this.db = db;
  }

  public upsertEvent(event: EventDefinition): void {
    this.db
      .prepare(
        `
      INSERT INTO events (event_id, slug, title, end_date, enable_neg_risk, neg_risk_augmented, raw_json, updated_at)
      VALUES (@event_id, @slug, @title, @end_date, @enable_neg_risk, @neg_risk_augmented, @raw_json, @updated_at)
      ON CONFLICT(event_id) DO UPDATE SET
        slug=excluded.slug,
        title=excluded.title,
        end_date=excluded.end_date,
        enable_neg_risk=excluded.enable_neg_risk,
        neg_risk_augmented=excluded.neg_risk_augmented,
        raw_json=excluded.raw_json,
        updated_at=excluded.updated_at
      `,
      )
      .run({
        event_id: event.eventId,
        slug: event.slug,
        title: event.title,
        end_date: event.endDate,
        enable_neg_risk: event.enableNegRisk ? 1 : 0,
        neg_risk_augmented: event.negRiskAugmented ? 1 : 0,
        raw_json: JSON.stringify(event),
        updated_at: Date.now(),
      });
  }

  public upsertMarket(market: MarketDefinition): void {
    this.db
      .prepare(
        `
      INSERT INTO markets (market_id, event_id, condition_id, slug, title, end_date, neg_risk, neg_risk_augmented, active, closed, accepting_orders, raw_json, updated_at)
      VALUES (@market_id, @event_id, @condition_id, @slug, @title, @end_date, @neg_risk, @neg_risk_augmented, @active, @closed, @accepting_orders, @raw_json, @updated_at)
      ON CONFLICT(market_id) DO UPDATE SET
        event_id=excluded.event_id,
        condition_id=excluded.condition_id,
        slug=excluded.slug,
        title=excluded.title,
        end_date=excluded.end_date,
        neg_risk=excluded.neg_risk,
        neg_risk_augmented=excluded.neg_risk_augmented,
        active=excluded.active,
        closed=excluded.closed,
        accepting_orders=excluded.accepting_orders,
        raw_json=excluded.raw_json,
        updated_at=excluded.updated_at
      `,
      )
      .run({
        market_id: market.marketId,
        event_id: market.eventId,
        condition_id: market.conditionId,
        slug: market.slug,
        title: market.title,
        end_date: market.endDate,
        neg_risk: market.negRisk ? 1 : 0,
        neg_risk_augmented: market.negRiskAugmented ? 1 : 0,
        active: market.active ? 1 : 0,
        closed: market.closed ? 1 : 0,
        accepting_orders: market.acceptingOrders ? 1 : 0,
        raw_json: JSON.stringify(market),
        updated_at: Date.now(),
      });

    const upsertToken = this.db.prepare(`
      INSERT INTO market_tokens (token_id, market_id, outcome, is_placeholder, raw_json, updated_at)
      VALUES (@token_id, @market_id, @outcome, @is_placeholder, @raw_json, @updated_at)
      ON CONFLICT(token_id) DO UPDATE SET
        market_id=excluded.market_id,
        outcome=excluded.outcome,
        is_placeholder=excluded.is_placeholder,
        raw_json=excluded.raw_json,
        updated_at=excluded.updated_at
    `);

    for (const token of market.outcomes) {
      upsertToken.run({
        token_id: token.tokenId,
        market_id: market.marketId,
        outcome: token.outcome,
        is_placeholder: token.isPlaceholder ? 1 : 0,
        raw_json: JSON.stringify(token),
        updated_at: Date.now(),
      });
    }
  }

  public getActiveMarkets(): MarketDefinition[] {
    const rows = this.db
      .prepare("SELECT raw_json FROM markets WHERE active = 1 AND closed = 0 AND accepting_orders = 1")
      .all() as Array<{ raw_json: string }>;
    return rows.map((row) => JSON.parse(row.raw_json) as MarketDefinition);
  }

  public getMarketsByIds(ids: string[]): MarketDefinition[] {
    if (ids.length === 0) {
      return [];
    }
    const placeholders = ids.map(() => "?").join(",");
    const rows = this.db
      .prepare(`SELECT raw_json FROM markets WHERE market_id IN (${placeholders})`)
      .all(...ids) as Array<{ raw_json: string }>;
    return rows.map((row) => JSON.parse(row.raw_json) as MarketDefinition);
  }

  public listMarketTokens(marketId: string): Array<{ tokenId: string; outcome: string }> {
    return this.db
      .prepare("SELECT token_id as tokenId, outcome FROM market_tokens WHERE market_id = ?")
      .all(marketId) as Array<{ tokenId: string; outcome: string }>;
  }

  public listEvents(): EventDefinition[] {
    const rows = this.db.prepare("SELECT raw_json FROM events").all() as Array<{ raw_json: string }>;
    return rows.map((row) => JSON.parse(row.raw_json) as EventDefinition);
  }

  public recordIntent(intent: TradeIntent): void {
    this.db
      .prepare(
        `
      INSERT OR IGNORE INTO trade_intents (intent_id, strategy, correlation_id, event_id, expected_net_cost, payout_coverage, min_expected_edge, payload_json, created_at)
      VALUES (@intent_id, @strategy, @correlation_id, @event_id, @expected_net_cost, @payout_coverage, @min_expected_edge, @payload_json, @created_at)
      `,
      )
      .run({
        intent_id: intent.intentId,
        strategy: intent.strategy,
        correlation_id: intent.correlationId,
        event_id: intent.eventId ?? null,
        expected_net_cost: intent.expectedNetCost,
        payout_coverage: intent.payoutCoverage,
        min_expected_edge: intent.minExpectedEdge,
        payload_json: JSON.stringify(intent),
        created_at: intent.createdAtMs,
      });
  }

  public recordOrder(order: {
    orderId: string;
    intentId?: string;
    correlationId: string;
    tokenId: string;
    side: "BUY" | "SELL";
    limitPrice: number;
    size: number;
    status: string;
    mode: "dryrun" | "live";
    raw: unknown;
  }): void {
    const now = Date.now();
    this.db
      .prepare(
        `
      INSERT INTO orders (order_id, intent_id, correlation_id, token_id, side, limit_price, size, status, mode, raw_json, created_at, updated_at)
      VALUES (@order_id, @intent_id, @correlation_id, @token_id, @side, @limit_price, @size, @status, @mode, @raw_json, @created_at, @updated_at)
      ON CONFLICT(order_id) DO UPDATE SET
        status=excluded.status,
        raw_json=excluded.raw_json,
        updated_at=excluded.updated_at
      `,
      )
      .run({
        order_id: order.orderId,
        intent_id: order.intentId ?? null,
        correlation_id: order.correlationId,
        token_id: order.tokenId,
        side: order.side,
        limit_price: order.limitPrice,
        size: order.size,
        status: order.status,
        mode: order.mode,
        raw_json: JSON.stringify(order.raw),
        created_at: now,
        updated_at: now,
      });
  }

  public updateOrderStatus(orderId: string, status: string, raw?: unknown): void {
    this.db
      .prepare("UPDATE orders SET status = ?, raw_json = COALESCE(?, raw_json), updated_at = ? WHERE order_id = ?")
      .run(status, raw ? JSON.stringify(raw) : null, Date.now(), orderId);
  }

  public recordFill(fill: FillUpdate & { fee: number; intentId?: string }): void {
    const fillId = `${fill.orderId}-${fill.timestampMs}-${correlationId()}`;
    this.db
      .prepare(
        `
      INSERT INTO fills (fill_id, order_id, intent_id, token_id, side, price, size, fee, raw_json, created_at)
      VALUES (@fill_id, @order_id, @intent_id, @token_id, @side, @price, @size, @fee, @raw_json, @created_at)
      `,
      )
      .run({
        fill_id: fillId,
        order_id: fill.orderId,
        intent_id: fill.intentId ?? null,
        token_id: fill.tokenId,
        side: fill.side,
        price: fill.price,
        size: fill.size,
        fee: fill.fee,
        raw_json: JSON.stringify(fill),
        created_at: fill.timestampMs,
      });
  }

  public upsertPosition(tokenId: string, quantity: number, avgEntry: number, realizedPnl: number): void {
    this.db
      .prepare(
        `
      INSERT INTO positions (token_id, quantity, avg_entry, realized_pnl, updated_at)
      VALUES (@token_id, @quantity, @avg_entry, @realized_pnl, @updated_at)
      ON CONFLICT(token_id) DO UPDATE SET
        quantity=excluded.quantity,
        avg_entry=excluded.avg_entry,
        realized_pnl=excluded.realized_pnl,
        updated_at=excluded.updated_at
      `,
      )
      .run({
        token_id: tokenId,
        quantity,
        avg_entry: avgEntry,
        realized_pnl: realizedPnl,
        updated_at: Date.now(),
      });
  }

  public listPositions(): Array<{ tokenId: string; quantity: number; avgEntry: number; realizedPnl: number }> {
    return this.db
      .prepare("SELECT token_id as tokenId, quantity, avg_entry as avgEntry, realized_pnl as realizedPnl FROM positions")
      .all() as Array<{ tokenId: string; quantity: number; avgEntry: number; realizedPnl: number }>;
  }

  public savePnlSnapshot(realized: number, unrealized: number, equity: number): void {
    this.db
      .prepare(
        `
      INSERT INTO pnl_snapshots (ts, realized, unrealized, equity)
      VALUES (?, ?, ?, ?)
      `,
      )
      .run(Date.now(), realized, unrealized, equity);
  }

  public recordRiskEvent(event: RiskEventRecord): void {
    this.db
      .prepare("INSERT INTO risk_events (ts, severity, reason, metadata_json) VALUES (?, ?, ?, ?)")
      .run(event.atMs, event.severity, event.reason, JSON.stringify(event.metadata ?? {}));
  }

  public openOrdersByToken(): Record<string, number> {
    const rows = this.db
      .prepare("SELECT token_id as tokenId, COUNT(*) as count FROM orders WHERE status IN ('live','partial','matched_pending') GROUP BY token_id")
      .all() as Array<{ tokenId: string; count: number }>;
    return Object.fromEntries(rows.map((row) => [row.tokenId, Number(row.count)]));
  }
}
