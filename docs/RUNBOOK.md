# Runbook

## 1. Build and Verify

Prerequisite: Node `20.x` (recommended for `better-sqlite3` ABI compatibility).

```bash
corepack pnpm install
corepack pnpm rebuild better-sqlite3
corepack pnpm -r run build
corepack pnpm test
```

## 2. Dry Run Startup

```bash
corepack pnpm trader --mode dryrun --markets <market_id_1,market_id_2>
```

Expected behavior:

- Connects to CLOB market websocket.
- Syncs Gamma metadata to SQLite.
- Logs opportunities or "no intent" cycles.
- Exposes `/metrics` and `/status` on `DASHBOARD_PORT`.

## 3. Live Startup

1. Populate `.env` from `.env.example` with production keys.
2. Ensure compliant network/location access before launch.
3. Run:

```bash
corepack pnpm trader --mode live --markets <market_id_1,market_id_2>
```

## 4. Market Discovery CLI

```bash
corepack pnpm trader --list-markets
```

Outputs cached `marketId`, `conditionId`, and token IDs.

## 5. Smoke Test (Mock Feed)

```bash
corepack pnpm smoke
```

This script:

- Finds an active binary market from Gamma.
- Starts a local mocked websocket feed.
- Runs trader in dryrun mode against mocked prices for 30s.

## 6. Safe Stop

- Preferred: send `SIGTERM` (systemd/docker stop).
- Bot path: attempts `cancelAll()` and closes WS before process exit.

## 7. Emergency Kill Switch

Create file at `KILL_SWITCH_PATH` (default `./KILL_SWITCH`):

```bash
touch KILL_SWITCH
```

Behavior:

- Risk engine halts trading.
- Execution engine sends cancel-all once.
- Process remains running for observability until manual restart/reset.

## 8. Key Rotation

1. Stop process (safe stop).
2. Rotate wallet/API credentials in secrets store and `.env`.
3. Restart in `dryrun` for connectivity check.
4. Restart in `live` once validated.

## 9. VPS Deployment (systemd example)

- Install Node 20+, corepack, git.
- Clone repo and run install/build.
- Create systemd unit running:

```bash
corepack pnpm --dir /opt/polyarb trader --mode live --markets <...>
```

- Set restart policy (`Restart=always`) and resource limits.

## 10. Database Backups

- SQLite file path: `DB_PATH`.
- Daily snapshot strategy:
  - stop service briefly, copy DB.
  - or use filesystem snapshots.
