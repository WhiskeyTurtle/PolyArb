import { existsSync } from "node:fs";
import type { TradeIntent } from "@polyarb/strategy-core";
import type {
  RiskConfig,
  RiskDecision,
  RiskEngine,
  RiskEvent,
  RiskEventHandler,
  RiskSnapshot,
  RiskStatus,
} from "./types.js";

const intentNotional = (intent: TradeIntent): number =>
  intent.legs.reduce((acc, leg) => acc + leg.price * leg.size, 0);

export class DefaultRiskEngine implements RiskEngine {
  private readonly config: RiskConfig;

  private readonly onEvent: RiskEventHandler;

  private halted = false;

  private haltReason?: string;

  private realizedPnlToday = 0;

  private equityPeak = 0;

  private equityCurrent = 0;

  private partialIncidents = 0;

  private repeated429 = 0;

  private wsInstability = 0;

  public constructor(config: RiskConfig, onEvent: RiskEventHandler = () => undefined) {
    this.config = config;
    this.onEvent = onEvent;
  }

  private emit(reason: string, severity: "warning" | "critical", metadata?: Record<string, string | number | boolean>): void {
    const event: RiskEvent = {
      atMs: Date.now(),
      reason,
      severity,
      metadata,
    };
    void this.onEvent(event);
  }

  private halt(reason: string, metadata?: Record<string, string | number | boolean>): void {
    if (this.halted) {
      return;
    }
    this.halted = true;
    this.haltReason = reason;
    this.emit(reason, "critical", metadata);
  }

  public status(): RiskStatus {
    return {
      halted: this.halted,
      reason: this.haltReason,
      realizedPnlToday: this.realizedPnlToday,
      equityPeak: this.equityPeak,
      equityCurrent: this.equityCurrent,
      partialIncidents: this.partialIncidents,
      repeated429: this.repeated429,
      wsInstability: this.wsInstability,
    };
  }

  public preTradeCheck(intent: TradeIntent, snapshot: RiskSnapshot): RiskDecision {
    if (this.halted) {
      return { ok: false, reason: `halted:${this.haltReason ?? "unknown"}` };
    }

    const notional = intentNotional(intent);

    for (const marketId of intent.marketIds) {
      const exposure = snapshot.marketExposure[marketId] ?? 0;
      if (exposure + notional > this.config.maxNotionalPerMarket) {
        return { ok: false, reason: `market_notional_limit:${marketId}` };
      }
    }

    if (intent.eventId) {
      const eventExposure = snapshot.eventExposure[intent.eventId] ?? 0;
      if (eventExposure + notional > this.config.maxNotionalPerEvent) {
        return { ok: false, reason: `event_notional_limit:${intent.eventId}` };
      }

      const directional = snapshot.netDirectionalByEvent[intent.eventId] ?? 0;
      if (Math.abs(directional) > this.config.maxNetDirectionalExposurePerEvent) {
        return { ok: false, reason: `directional_limit:${intent.eventId}` };
      }
    }

    for (const leg of intent.legs) {
      const openOrders = snapshot.openOrdersByToken[leg.tokenId] ?? 0;
      if (openOrders >= this.config.maxOpenOrdersPerToken) {
        return { ok: false, reason: `open_order_limit:${leg.tokenId}` };
      }
    }

    const concentrationLimit = snapshot.capital * this.config.maxMarketConcentrationPct;
    for (const marketId of intent.marketIds) {
      const exposure = snapshot.marketExposure[marketId] ?? 0;
      if (exposure > concentrationLimit) {
        return { ok: false, reason: `market_concentration:${marketId}` };
      }
    }

    return { ok: true };
  }

  public updateRealizedPnl(delta: number): void {
    this.realizedPnlToday += delta;
    if (Math.abs(this.realizedPnlToday) > this.config.dailyMaxLoss && this.realizedPnlToday < 0) {
      this.halt("daily_max_loss_breached", { realizedPnlToday: this.realizedPnlToday });
    }
  }

  public updateEquity(markedEquity: number): void {
    this.equityCurrent = markedEquity;
    this.equityPeak = Math.max(this.equityPeak, markedEquity);
    const drawdown = this.equityPeak - this.equityCurrent;
    if (drawdown > this.config.rollingMaxDrawdown) {
      this.halt("rolling_drawdown_breached", { drawdown, equityPeak: this.equityPeak, equityCurrent: this.equityCurrent });
    }
  }

  public onPartialIncident(): void {
    this.partialIncidents += 1;
    this.emit("partial_fill_incident", "warning", { count: this.partialIncidents });
    if (this.partialIncidents >= this.config.maxPartialIncidents) {
      this.halt("partial_fill_limit_breached", { count: this.partialIncidents });
    }
  }

  public onRateLimitError(statusCode: number): void {
    if (statusCode !== 429) {
      return;
    }
    this.repeated429 += 1;
    this.emit("rate_limit_incident", "warning", { count: this.repeated429 });
    if (this.repeated429 >= this.config.maxRepeated429) {
      this.halt("rate_limit_limit_breached", { count: this.repeated429 });
    }
  }

  public onWsInstability(): void {
    this.wsInstability += 1;
    this.emit("ws_instability_incident", "warning", { count: this.wsInstability });
    if (this.wsInstability >= this.config.maxWsInstability) {
      this.halt("ws_instability_limit_breached", { count: this.wsInstability });
    }
  }

  public checkSystemHealth(lastWsUpdateMs: number, nowMs: number): void {
    if (nowMs - lastWsUpdateMs > this.config.staleFeedSeconds * 1_000) {
      this.halt("stale_feed_detected", { staleMs: nowMs - lastWsUpdateMs });
    }
  }

  public checkKillSwitch(): void {
    if (existsSync(this.config.killSwitchPath)) {
      this.halt("manual_kill_switch");
    }
  }

  public resetManual(reason: string): void {
    this.halted = false;
    this.haltReason = undefined;
    this.partialIncidents = 0;
    this.repeated429 = 0;
    this.wsInstability = 0;
    this.emit("manual_reset", "warning", { reason });
  }
}

export const buildDefaultRiskConfig = (): RiskConfig => ({
  maxNotionalPerMarket: 500,
  maxNotionalPerEvent: 1_000,
  maxOpenOrdersPerToken: 3,
  maxNetDirectionalExposurePerEvent: 400,
  maxMarketConcentrationPct: 0.2,
  dailyMaxLoss: 200,
  rollingMaxDrawdown: 250,
  staleFeedSeconds: 10,
  maxPartialIncidents: 4,
  maxRepeated429: 8,
  maxWsInstability: 8,
  killSwitchPath: "./KILL_SWITCH",
});
