import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DefaultRiskEngine } from "./risk-engine.js";
import type { RiskConfig, RiskSnapshot } from "./types.js";

const sampleConfig = (): RiskConfig => ({
  maxNotionalPerMarket: 100,
  maxNotionalPerEvent: 200,
  maxOpenOrdersPerToken: 2,
  maxNetDirectionalExposurePerEvent: 100,
  maxMarketConcentrationPct: 0.5,
  dailyMaxLoss: 50,
  rollingMaxDrawdown: 40,
  staleFeedSeconds: 1,
  maxPartialIncidents: 2,
  maxRepeated429: 2,
  maxWsInstability: 2,
  killSwitchPath: "./KILL_SWITCH_TEST",
});

const snapshot: RiskSnapshot = {
  capital: 1000,
  totalExposure: 10,
  marketExposure: { "m-1": 20 },
  eventExposure: { "e-1": 50 },
  openOrdersByToken: { "t-1": 0 },
  netDirectionalByEvent: { "e-1": 10 },
};

describe("risk engine", () => {
  it("rejects intent when market notional would breach", () => {
    const risk = new DefaultRiskEngine(sampleConfig());
    const decision = risk.preTradeCheck(
      {
        intentId: "intent-1",
        strategy: "parity",
        correlationId: "corr-1",
        createdAtMs: Date.now(),
        eventId: "e-1",
        marketIds: ["m-1"],
        minExpectedEdge: 0.01,
        expectedNetCost: 120,
        payoutCoverage: 100,
        maxDecisionLatencyMs: 100,
        maxSlippageTicks: 2,
        legs: [
          {
            tokenId: "t-1",
            side: "BUY",
            price: 0.6,
            size: 200,
            tif: "FOK",
            expectedCost: 120,
            marketId: "m-1",
          },
        ],
      },
      snapshot,
    );

    expect(decision.ok).toBe(false);
    expect(decision.reason).toContain("market_notional_limit");
  });

  it("halts on drawdown breach", () => {
    const risk = new DefaultRiskEngine(sampleConfig());
    risk.updateEquity(100);
    risk.updateEquity(50);
    expect(risk.status().halted).toBe(true);
    expect(risk.status().reason).toBe("rolling_drawdown_breached");
  });

  it("halts on stale feed", () => {
    const risk = new DefaultRiskEngine(sampleConfig());
    const now = Date.now();
    risk.checkSystemHealth(now - 5_000, now);
    expect(risk.status().halted).toBe(true);
    expect(risk.status().reason).toBe("stale_feed_detected");
  });

  it("halts on kill switch file", () => {
    const dir = mkdtempSync(join(tmpdir(), "polyarb-risk-"));
    const killPath = join(dir, "KILL_SWITCH");
    const config = sampleConfig();
    config.killSwitchPath = killPath;

    const risk = new DefaultRiskEngine(config);
    writeFileSync(killPath, "halt");
    risk.checkKillSwitch();

    expect(risk.status().halted).toBe(true);
    expect(risk.status().reason).toBe("manual_kill_switch");

    rmSync(dir, { recursive: true, force: true });
  });
});
