# Configuration

All runtime config is environment-driven and validated with `zod` at startup.

## Required for Live Trading

- `MODE=live`
- `WALLET_PRIVATE_KEY`
- `POLY_CHAIN_ID` (`137` mainnet)
- `POLY_SIGNATURE_TYPE`
- Optional but recommended if already provisioned: `CLOB_API_KEY`, `CLOB_API_SECRET`, `CLOB_API_PASSPHRASE`

If API key credentials are omitted in live mode, the app attempts `createOrDeriveApiKey` using the wallet key.

## Core Endpoints

- `POLY_CLOB_REST_URL` default `https://clob.polymarket.com`
- `POLY_CLOB_WS_URL` default `wss://ws-subscriptions-clob.polymarket.com/ws`
- `POLY_GAMMA_URL` default `https://gamma-api.polymarket.com`

## Strategy Controls

- `MIN_EDGE`: minimum post-cost edge required.
- `MIN_DEPTH`: minimum tradable depth per leg.
- `DEFAULT_SIZE`: base per-leg size before depth clipping.
- `PERSISTENCE_TICKS`: consecutive ticks required before firing.
- `SLIPPAGE_BUFFER`: additive cost buffer in edge checks.
- `LATENCY_BUFFER`: additive latency risk buffer.
- `INCLUDE_PLACEHOLDER_OUTCOMES`: include "Other"-style outcomes in baskets.

## Execution Controls

- `INTENT_TIMEOUT_MS`: fill wait timeout per intent.
- `UNWIND_TIMEOUT_MS`: timeout budget for emergency flatten.
- `PREFER_BATCH_SUBMISSION`: attempt `/orders` batch before fallback.

## Risk Controls

- `MAX_NOTIONAL_PER_MARKET`
- `MAX_NOTIONAL_PER_EVENT`
- `MAX_OPEN_ORDERS_PER_TOKEN`
- `MAX_NET_DIRECTIONAL_EXPOSURE_PER_EVENT`
- `MAX_MARKET_CONCENTRATION_PCT`
- `DAILY_MAX_LOSS`
- `ROLLING_MAX_DRAWDOWN`
- `STALE_FEED_SECONDS`
- `MAX_PARTIAL_INCIDENTS`
- `MAX_REPEATED_429`
- `MAX_WS_INSTABILITY`
- `KILL_SWITCH_PATH`

## Rate Limits

Token-bucket categories:

- Public CLOB: `RATE_PUBLIC_CAPACITY`, `RATE_PUBLIC_REFILL`
- Private CLOB: `RATE_PRIVATE_CAPACITY`, `RATE_PRIVATE_REFILL`
- Gamma: `RATE_GAMMA_CAPACITY`, `RATE_GAMMA_REFILL`

## Allowlists

- `MARKET_ALLOWLIST`: comma-separated market IDs.
- `TOKEN_ALLOWLIST`: comma-separated token IDs.

CLI flags override env allowlists:

- `--markets <id1,id2,...>`
- `--tokens <id1,id2,...>`

## Operational Ports

- `DASHBOARD_PORT` serves `/healthz`, `/status`, `/metrics`.
- `METRICS_PORT` is retained in config for compatibility, but metrics are served from dashboard listener in current build.
