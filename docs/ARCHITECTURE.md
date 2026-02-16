# Architecture

## System Diagram

```text
Gamma API -----------------------> MarketMetadataService -----> SQLite (events/markets/tokens)
                                         |
                                         v
CLOB WS (market) --> PolymarketWsClient --> OrderBookStore -----> StrategyEngine
CLOB WS (user)   --> PolymarketWsClient --> ExecutionEngine <---- StrategyEngine (TradeIntents)
                                              |      |
                                              |      v
                                              |   RiskEngine (pre/post-trade gates, kill switch)
                                              v
                                        CLOB REST (signed orders/cancel)
                                              |
                                              v
                                          SQLite (orders/fills/positions/pnl/risk)

Prometheus /metrics <------------------- Monitoring (prom-client)
Console/Webhook alerts <---------------- AlertDispatcher
```

## Package Responsibilities

- `apps/trader`
  - Process entrypoint and lifecycle orchestration.
  - Loads typed config, starts WS/metadata loops, runs strategy cadence.
  - Hosts `/metrics`, `/status`, `/healthz`.

- `packages/polymarket-client`
  - Official CLOB adapter (`@polymarket/clob-client`) for signed REST trading.
  - Market and user websocket client with reconnect + ping.
  - Gamma API fetch adapter.
  - Global endpoint token-bucket throttling + retry/backoff.

- `packages/data`
  - SQLite schema migration and repositories.
  - Metadata sync service (events/markets/tokens from Gamma).
  - In-memory `OrderBookStore`.
  - `PositionService` for realized/unrealized PnL.

- `packages/strategy-core`
  - Shared strategy interfaces/types.
  - Orderbook math and fee abstraction.
  - Linked-market scoring helpers.
  - ILP min-cost cover solver wrapper.

- `packages/strategies`
  - `BinaryParityStrategy` (`YES+NO < 1`).
  - `MultiOutcomeBasketStrategy` (sum of YES across outcomes/events).
  - `CombinatorialCoverageStrategy` (linked-market cover via ILP states).

- `packages/execution`
  - Multi-leg intent execution (batch if enabled, otherwise near-simultaneous).
  - Fill tracker and timeout handling.
  - Partial-fill unwind/flatten logic.

- `packages/risk`
  - Exposure limits, drawdown/day loss controls.
  - Stale-feed detection, repeated 429 breaker, partial-fill breaker.
  - Manual kill switch via file.

- `packages/monitoring`
  - Structured logging (`pino`).
  - Prometheus metrics registry and counters/histograms.
  - Console/webhook alert dispatch.

- `packages/utils`
  - Retry, token-bucket limiter, IDs, helpers.

## Determinism and Auditability

- Every intent is stored before execution (`trade_intents` table).
- Each leg is persisted with `intent_id` + `correlation_id`.
- Fill/order state transitions are durable in SQLite.
- PnL snapshots and risk events are continuously persisted.
- Idempotency is enforced at intent DB level (`intent_id` primary key).

## Known Adapter Assumptions

- Batch endpoint behavior for strict all-or-none is not guaranteed by client docs, so execution still includes partial/unwind controls.
- User websocket message variants differ across events; parser uses tolerant field mapping and polling fallback remains available.
- Fee endpoint availability varies per market; fee model falls back to 0 when unavailable.
