import type { TradeIntent, FillUpdate } from "@polyarb/strategy-core";

export interface ExecutionConfig {
  mode: "dryrun" | "live";
  intentTimeoutMs: number;
  unwindTimeoutMs: number;
  preferBatchSubmission: boolean;
  slippageTicksCap: number;
}

export interface ExecutionResult {
  intentId: string;
  success: boolean;
  partial: boolean;
  orderIds: string[];
  filledLegs: number;
  unwindApplied: boolean;
  error?: string;
}

export interface OrderStateUpdate {
  orderId: string;
  status: string;
  tokenId?: string;
  side?: "BUY" | "SELL";
  timestampMs: number;
  raw: unknown;
}

export interface FillHandler {
  onFill(fill: FillUpdate): void;
  onOrderStatus(update: OrderStateUpdate): void;
}

export interface UnwindResult {
  success: boolean;
  orderIds: string[];
  cost: number;
}

export interface ActiveIntentState {
  intent: TradeIntent;
  orderIds: string[];
  createdAtMs: number;
}
