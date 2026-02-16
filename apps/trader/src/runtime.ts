import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import express from "express";
import type { Request, Response } from "express";
import {
  openDatabase,
  migrate,
  TradingRepository,
  MarketMetadataService,
  OrderBookStore,
  PositionService,
} from "@polyarb/data";
import { PolymarketClobAdapter, PolymarketWsClient } from "@polyarb/polymarket-client";
import { ApiFeeModel } from "@polyarb/strategy-core";
import {
  BinaryParityStrategy,
  CombinatorialCoverageStrategy,
  MultiOutcomeBasketStrategy,
} from "@polyarb/strategies";
import { ExecutionEngine } from "@polyarb/execution";
import { AlertDispatcher, createLogger, TraderMetrics } from "@polyarb/monitoring";
import { DefaultRiskEngine } from "@polyarb/risk";
import { sleep } from "@polyarb/utils";
import type { TraderConfig } from "./config.js";

const createDashboardServer = (
  metrics: TraderMetrics,
  config: TraderConfig,
  state: { getStatus: () => Record<string, unknown> },
): express.Express => {
  const app = express();

  app.get("/healthz", (_req: Request, res: Response) => {
    res.json({ ok: true, mode: config.mode, now: new Date().toISOString() });
  });

  app.get("/status", (_req: Request, res: Response) => {
    res.json(state.getStatus());
  });

  app.get("/metrics", async (_req: Request, res: Response) => {
    res.set("Content-Type", metrics.registry.contentType);
    res.send(await metrics.registry.metrics());
  });

  app.get("/", (_req: Request, res: Response) => {
    res.set("Content-Type", "text/html");
    res.send(`<!doctype html>
<html>
<head><meta charset="utf-8" /><title>PolyArb</title></head>
<body>
<h1>PolyArb Trader</h1>
<p><a href="/healthz">healthz</a></p>
<p><a href="/status">status</a></p>
<p><a href="/metrics">metrics</a></p>
</body>
</html>`);
  });

  return app;
};

export const runTrader = async (config: TraderConfig): Promise<void> => {
  mkdirSync(dirname(config.dbPath), { recursive: true });

  const logger = createLogger({
    name: "polyarb-trader",
    level: config.log.level,
    pretty: config.log.pretty,
  });

  const metrics = new TraderMetrics();
  const alerts = new AlertDispatcher(config.alertWebhookUrl);

  const db = openDatabase(config.dbPath);
  migrate(db);
  const repo = new TradingRepository(db);

  const client = new PolymarketClobAdapter({
    mode: config.mode,
    clobRestUrl: config.client.clobRestUrl,
    clobWsUrl: config.client.clobWsUrl,
    gammaUrl: config.client.gammaUrl,
    auth: {
      chainId: config.client.chainId,
      signatureType: config.client.signatureType,
      funderAddress: config.client.funderAddress,
      walletPrivateKey: config.client.walletPrivateKey,
      apiKey: config.client.apiKey,
      apiSecret: config.client.apiSecret,
      apiPassphrase: config.client.apiPassphrase,
    },
    rateLimit: config.client.rateLimit,
  });

  await client.init();

  const metadataService = new MarketMetadataService(client, repo);
  const initial = await metadataService.syncAll(100);
  logger.info(initial, "metadata synced");

  if (config.listMarkets) {
    const markets = repo.getActiveMarkets();
    const maxRows = 200;
    for (const market of markets.slice(0, maxRows)) {
      logger.info(
        {
          marketId: market.marketId,
          eventId: market.eventId,
          slug: market.slug,
          title: market.title,
          conditionId: market.conditionId,
          tokenIds: market.outcomes.map((token) => `${token.outcome}:${token.tokenId}`).join(","),
        },
        "market",
      );
    }
    if (markets.length > maxRows) {
      logger.info(
        { shown: maxRows, total: markets.length },
        "market list truncated; use --markets/--tokens filters for targeted runs",
      );
    }
    return;
  }

  const filteredMarkets = repo.getActiveMarkets().filter((market) => {
    if (config.allowlist.markets.length > 0 && !config.allowlist.markets.includes(market.marketId)) {
      return false;
    }

    if (config.allowlist.tokens.length > 0) {
      const tokens = market.outcomes.map((token) => token.tokenId);
      if (!tokens.some((token) => config.allowlist.tokens.includes(token))) {
        return false;
      }
    }

    return true;
  });

  const marketTokenIds = [...new Set(filteredMarkets.flatMap((market) => market.outcomes.map((token) => token.tokenId)))];
  const conditionIds = [...new Set(filteredMarkets.map((market) => market.conditionId))];

  const orderbooks = new OrderBookStore();
  const positions = new PositionService(repo);

  const risk = new DefaultRiskEngine(config.risk, async (event) => {
    repo.recordRiskEvent(event);
    metrics.riskHalts.inc({ reason: event.reason });
    await alerts.send({
      severity: event.severity === "critical" ? "critical" : "warning",
      title: event.reason,
      message: `Risk event: ${event.reason}`,
      metadata: event.metadata,
    });
  });

  const execution = new ExecutionEngine(
    {
      mode: config.mode,
      intentTimeoutMs: config.execution.intentTimeoutMs,
      unwindTimeoutMs: config.execution.unwindTimeoutMs,
      preferBatchSubmission: config.execution.preferBatchSubmission,
      slippageTicksCap: config.strategies.maxSlippageTicks,
    },
    {
      client,
      repo,
      orderbooks,
      positions,
      risk,
      metrics,
      logger,
      getRiskSnapshot: () => {
        const net = positions.netExposureByToken();
        const marketExposure: Record<string, number> = {};
        const eventExposure: Record<string, number> = {};
        const directionalByEvent: Record<string, number> = {};

        for (const market of filteredMarkets) {
          let exposure = 0;
          for (const token of market.outcomes) {
            exposure += Math.abs(net[token.tokenId] ?? 0);
          }
          marketExposure[market.marketId] = exposure;
          eventExposure[market.eventId] = (eventExposure[market.eventId] ?? 0) + exposure;
          directionalByEvent[market.eventId] = (directionalByEvent[market.eventId] ?? 0) + exposure;
        }

        return {
          capital: config.capital,
          totalExposure: Object.values(net).reduce((acc, qty) => acc + Math.abs(qty), 0),
          marketExposure,
          eventExposure,
          openOrdersByToken: repo.openOrdersByToken(),
          netDirectionalByEvent: directionalByEvent,
        };
      },
    },
  );

  const feeModel = new ApiFeeModel({
    getFeeRateBps: async (tokenId: string) => client.getFeeRateBps(tokenId),
  });

  const strategyProvider = {
    getMarkets: () => filteredMarkets,
    getBooks: (tokenIds: string[]) => new Map(orderbooks.getMany(tokenIds).map((book) => [book.tokenId, book])),
  };

  const sharedStrategyConfig = {
    minEdge: config.strategies.minEdge,
    slippageBuffer: config.strategies.slippageBuffer,
    latencyBuffer: config.strategies.latencyBuffer,
    minDepth: config.strategies.minDepth,
    defaultSize: config.strategies.defaultSize,
    persistenceTicks: config.strategies.persistenceTicks,
    maxSlippageTicks: config.strategies.maxSlippageTicks,
    maxDecisionLatencyMs: config.strategies.maxDecisionLatencyMs,
  };

  const strategies = [
    new BinaryParityStrategy({ config: sharedStrategyConfig, feeModel, data: strategyProvider }),
    new MultiOutcomeBasketStrategy(
      { config: sharedStrategyConfig, feeModel, data: strategyProvider },
      { includePlaceholderOutcomes: config.strategies.includePlaceholderOutcomes },
    ),
    new CombinatorialCoverageStrategy({ config: sharedStrategyConfig, feeModel, data: strategyProvider }),
  ];

  const ws = new PolymarketWsClient({
    wsBaseUrl: config.client.clobWsUrl,
    marketTokenIds,
    userConditionIds: conditionIds,
    creds: client.getUserApiCreds(),
    enableUserStream: config.client.enableUserWs,
    reconnectBaseMs: 500,
    reconnectMaxMs: 10_000,
  });

  ws.on("orderbook", (snapshot) => {
    orderbooks.upsert(snapshot);
  });

  ws.on("fill", (fill) => {
    execution.onFill(fill);
  });

  ws.on("orderStatus", (update) => {
    execution.onOrderStatus(update);
  });

  ws.on("wsError", (error) => {
    logger.warn({ err: error }, "websocket error");
    risk.onWsInstability();
  });

  await ws.start();

  const dashboardApp = createDashboardServer(metrics, config, {
    getStatus: () => ({
      mode: config.mode,
      markets: filteredMarkets.length,
      tokens: marketTokenIds.length,
      risk: risk.status(),
      wsLastMessageMs: ws.getLastMarketMessageMs(),
      nowMs: Date.now(),
    }),
  });

  const server = dashboardApp.listen(config.dashboardPort, () => {
    logger.info({ port: config.dashboardPort }, "dashboard server started");
  });

  let lastMetadataSync = Date.now();
  let haltedOnce = false;
  const seenFillIds = new Set<string>();

  const stop = async () => {
    logger.info("shutdown signal received");
    ws.stop();
    await execution.cancelAll().catch((error) => {
      logger.error({ err: error }, "cancel all failed during shutdown");
    });
    server.close();
    db.close();
  };

  process.once("SIGINT", () => {
    void stop().finally(() => process.exit(0));
  });
  process.once("SIGTERM", () => {
    void stop().finally(() => process.exit(0));
  });

  logger.info(
    {
      mode: config.mode,
      markets: filteredMarkets.length,
      tokens: marketTokenIds.length,
      allowMarkets: config.allowlist.markets,
      allowTokens: config.allowlist.tokens,
    },
    "trader started",
  );

  while (true) {
    const now = Date.now();

    if (config.client.enableUserWs === false && client.isLive()) {
      const fills = await client.fetchRecentFills();
      for (const fill of fills) {
        const key = `${fill.orderId}-${fill.timestampMs}`;
        if (seenFillIds.has(key)) {
          continue;
        }
        seenFillIds.add(key);
        execution.onFill(fill);
      }
    }

    risk.checkKillSwitch();
    risk.checkSystemHealth(ws.getLastMarketMessageMs(), now);
    const status = risk.status();

    if (status.halted) {
      if (!haltedOnce) {
        haltedOnce = true;
        await execution.cancelAll().catch((error) => {
          logger.error({ err: error }, "cancel all failed on halt");
        });
      }
      await sleep(config.strategyCadenceMs);
      continue;
    }

    const pnl = positions.markToMarket((tokenId, quantity) => {
      const book = orderbooks.get(tokenId);
      if (!book) {
        return 0;
      }
      if (quantity >= 0) {
        return book.bids[0]?.price ?? 0;
      }
      return book.asks[0]?.price ?? 1;
    });

    risk.updateEquity(pnl.equity);
    risk.updateRealizedPnl(0);

    metrics.pnlGauge.set({ type: "realized" }, pnl.realized);
    metrics.pnlGauge.set({ type: "unrealized" }, pnl.unrealized);
    metrics.wsLagGauge.set(Math.max(0, (Date.now() - ws.getLastMarketMessageMs()) / 1000));

    if (now - lastMetadataSync > config.metadataSyncMinutes * 60_000) {
      const updated = await metadataService.syncAll(100);
      logger.info(updated, "metadata resynced");
      lastMetadataSync = now;
    }

    const intents = (
      await Promise.all(
        strategies.map(async (strategy) => {
          const generated = await strategy.evaluate(now);
          for (let i = 0; i < generated.length; i += 1) {
            metrics.opportunitiesDetected.inc({ strategy: strategy.name });
          }
          return generated;
        }),
      )
    ).flat();

    for (const intent of intents) {
      logger.info(
        {
          intentId: intent.intentId,
          strategy: intent.strategy,
          legs: intent.legs.length,
          expectedNetCost: intent.expectedNetCost,
          payoutCoverage: intent.payoutCoverage,
        },
        "executing intent",
      );

      const started = Date.now();
      const result = await execution.executeIntent(intent);
      const elapsed = Date.now() - started;
      metrics.executionLatency.observe({ strategy: intent.strategy }, elapsed);

      logger.info(
        {
          intentId: intent.intentId,
          success: result.success,
          partial: result.partial,
          unwind: result.unwindApplied,
          error: result.error,
          elapsed,
        },
        "intent complete",
      );
    }

    await sleep(config.strategyCadenceMs);
  }
};
