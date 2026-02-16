# Operations

## Monitoring Checklist

- `trader_opportunities_detected_total` increasing when markets are active.
- `trader_intents_executed_total{result="success"}` non-zero in live opportunities.
- `trader_partial_incidents_total` stays low; investigate spikes.
- `trader_ws_last_update_seconds` remains below stale threshold.
- `trader_equity_pnl{type="realized"}` and `{type="unrealized"}` trends are expected.

## Alert Conditions

Critical (halt expected):

- `daily_max_loss_breached`
- `rolling_drawdown_breached`
- `stale_feed_detected`
- `manual_kill_switch`
- `partial_fill_limit_breached`
- `rate_limit_limit_breached`
- `ws_instability_limit_breached`

Warnings:

- individual partial-fill incidents
- individual 429 incidents
- websocket reconnect churn

## Incident Playbooks

### A) Stale Feed Halt

1. Confirm websocket endpoint reachability.
2. Check token subscription size and upstream status.
3. Remove root cause.
4. Restart process after validation.

### B) Repeated Partial Fills

1. Lower size (`DEFAULT_SIZE`) and/or tighten slippage settings.
2. Narrow market allowlist to liquid names only.
3. Temporarily disable combinatorial strategy by code/config gate if needed.

### C) Drawdown Breach

1. Keep trading halted.
2. Export fills/orders for review.
3. Recalculate realized and marked PnL independently.
4. Reset only after explicit operator approval.

### D) Repeated 429s

1. Increase refill/limit intervals conservatively.
2. Reduce strategy cadence.
3. Prefer websocket-driven state and reduce fallback polling.

## Daily Operator Routine

1. Check `/status` and `/metrics` after startup.
2. Confirm fresh metadata sync in logs.
3. Verify no active risk halt reason.
4. Track partial incidents and execution latency buckets.
5. Validate DB growth and backup health.
