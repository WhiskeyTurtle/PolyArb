import type { FeeModel, MarketDefinition, OrderBookSnapshot, TradeIntent } from "@polyarb/strategy-core";

export interface StrategySharedConfig {
  minEdge: number;
  slippageBuffer: number;
  latencyBuffer: number;
  minDepth: number;
  defaultSize: number;
  persistenceTicks: number;
  maxSlippageTicks: number;
  maxDecisionLatencyMs: number;
}

export interface StrategyDataProvider {
  getMarkets(): MarketDefinition[];
  getBooks(tokenIds: string[]): Map<string, OrderBookSnapshot>;
}

export interface RunnableStrategy {
  readonly name: "parity" | "basket" | "combinatorial";
  evaluate(nowMs: number): Promise<TradeIntent[]>;
}

export interface StrategyDependencies {
  config: StrategySharedConfig;
  feeModel: FeeModel;
  data: StrategyDataProvider;
}
