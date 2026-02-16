import { Registry, collectDefaultMetrics, Counter, Gauge, Histogram } from "prom-client";

export class TraderMetrics {
  public readonly registry: Registry;

  public readonly opportunitiesDetected: Counter<string>;

  public readonly intentsExecuted: Counter<string>;

  public readonly partialIncidents: Counter<string>;

  public readonly riskHalts: Counter<string>;

  public readonly openOrdersGauge: Gauge<string>;

  public readonly wsLagGauge: Gauge<string>;

  public readonly pnlGauge: Gauge<string>;

  public readonly executionLatency: Histogram<string>;

  public constructor() {
    this.registry = new Registry();
    collectDefaultMetrics({ register: this.registry });

    this.opportunitiesDetected = new Counter({
      name: "trader_opportunities_detected_total",
      help: "Total opportunities detected",
      labelNames: ["strategy"],
      registers: [this.registry],
    });

    this.intentsExecuted = new Counter({
      name: "trader_intents_executed_total",
      help: "Total intents attempted",
      labelNames: ["strategy", "result"],
      registers: [this.registry],
    });

    this.partialIncidents = new Counter({
      name: "trader_partial_incidents_total",
      help: "Partial fill incidents",
      labelNames: ["strategy"],
      registers: [this.registry],
    });

    this.riskHalts = new Counter({
      name: "trader_risk_halts_total",
      help: "Risk halt count",
      labelNames: ["reason"],
      registers: [this.registry],
    });

    this.openOrdersGauge = new Gauge({
      name: "trader_open_orders",
      help: "Open order count",
      registers: [this.registry],
    });

    this.wsLagGauge = new Gauge({
      name: "trader_ws_last_update_seconds",
      help: "Seconds since last websocket update",
      registers: [this.registry],
    });

    this.pnlGauge = new Gauge({
      name: "trader_equity_pnl",
      help: "Current marked PnL",
      labelNames: ["type"],
      registers: [this.registry],
    });

    this.executionLatency = new Histogram({
      name: "trader_execution_latency_ms",
      help: "Execution latency in milliseconds",
      buckets: [10, 50, 100, 250, 500, 1000, 2500, 5000],
      labelNames: ["strategy"],
      registers: [this.registry],
    });
  }
}
