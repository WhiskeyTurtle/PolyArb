import type { TradeIntent } from "@polyarb/strategy-core";

export interface RiskConfig {
  maxNotionalPerMarket: number;
  maxNotionalPerEvent: number;
  maxOpenOrdersPerToken: number;
  maxNetDirectionalExposurePerEvent: number;
  maxMarketConcentrationPct: number;
  dailyMaxLoss: number;
  rollingMaxDrawdown: number;
  staleFeedSeconds: number;
  maxPartialIncidents: number;
  maxRepeated429: number;
  maxWsInstability: number;
  killSwitchPath: string;
}

export interface RiskSnapshot {
  capital: number;
  totalExposure: number;
  marketExposure: Record<string, number>;
  eventExposure: Record<string, number>;
  openOrdersByToken: Record<string, number>;
  netDirectionalByEvent: Record<string, number>;
}

export interface RiskDecision {
  ok: boolean;
  reason?: string;
}

export interface RiskStatus {
  halted: boolean;
  reason?: string;
  realizedPnlToday: number;
  equityPeak: number;
  equityCurrent: number;
  partialIncidents: number;
  repeated429: number;
  wsInstability: number;
}

export interface RiskEvent {
  atMs: number;
  reason: string;
  severity: "warning" | "critical";
  metadata?: Record<string, string | number | boolean>;
}

export type RiskEventHandler = (event: RiskEvent) => Promise<void> | void;

export interface RiskEngine {
  status(): RiskStatus;
  preTradeCheck(intent: TradeIntent, snapshot: RiskSnapshot): RiskDecision;
  updateRealizedPnl(delta: number): void;
  updateEquity(markedEquity: number): void;
  onPartialIncident(): void;
  onRateLimitError(statusCode: number): void;
  onWsInstability(): void;
  checkSystemHealth(lastWsUpdateMs: number, nowMs: number): void;
  checkKillSwitch(): void;
  resetManual(reason: string): void;
}
