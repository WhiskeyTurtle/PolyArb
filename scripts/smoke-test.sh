#!/usr/bin/env bash
set -euo pipefail
corepack pnpm --filter @polyarb/trader run smoke
