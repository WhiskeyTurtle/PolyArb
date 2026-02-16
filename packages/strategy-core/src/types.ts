export type TokenId = string;
export type MarketId = string;
export type EventId = string;

export type Side = "BUY" | "SELL";

export interface OrderBookLevel {
  price: number;
  size: number;
}

export interface OrderBookSnapshot {
  tokenId: TokenId;
  marketId?: MarketId;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
  updatedAtMs: number;
  sequence?: number;
}

export interface MarketToken {
  tokenId: TokenId;
  outcome: string;
  isPlaceholder?: boolean;
}

export interface MarketDefinition {
  marketId: MarketId;
  conditionId: string;
  slug: string;
  title: string;
  endDate: string;
  eventId: EventId;
  eventTitle: string;
  eventSlug: string;
  outcomes: MarketToken[];
  negRisk: boolean;
  negRiskAugmented: boolean;
  active: boolean;
  closed: boolean;
  acceptingOrders: boolean;
}

export interface EventDefinition {
  eventId: EventId;
  slug: string;
  title: string;
  endDate: string;
  enableNegRisk: boolean;
  negRiskAugmented: boolean;
  markets: MarketDefinition[];
}

export interface TradeLeg {
  tokenId: TokenId;
  side: Side;
  price: number;
  size: number;
  tif: "FOK" | "FAK" | "GTC";
  expectedCost: number;
  marketId?: MarketId;
  conditionId?: string;
}

export type StrategyKind = "parity" | "basket" | "combinatorial";

export interface TradeIntent {
  intentId: string;
  strategy: StrategyKind;
  correlationId: string;
  createdAtMs: number;
  eventId?: EventId;
  marketIds: MarketId[];
  minExpectedEdge: number;
  expectedNetCost: number;
  payoutCoverage: number;
  legs: TradeLeg[];
  maxDecisionLatencyMs: number;
  maxSlippageTicks: number;
  metadata?: Record<string, string | number | boolean>;
}

export interface FillUpdate {
  orderId: string;
  tokenId: TokenId;
  side: Side;
  price: number;
  size: number;
  status: "matched" | "live" | "canceled" | "rejected" | "partial";
  intentId?: string;
  correlationId?: string;
  timestampMs: number;
}

export interface OpportunityResult {
  intent: TradeIntent;
  edge: number;
  requiredDepth: number;
}

export interface PositionSnapshot {
  tokenId: TokenId;
  quantity: number;
  averageEntryPrice: number;
  realizedPnl: number;
  unrealizedPnl: number;
}

export interface StrategyContext {
  nowMs: number;
  slippageBuffer: number;
  latencyBuffer: number;
  minEdge: number;
  persistenceTicks: number;
}

export interface Strategy {
  readonly name: StrategyKind;
  onTick(nowMs: number): OpportunityResult[];
}
