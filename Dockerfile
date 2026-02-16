FROM node:20-bookworm-slim

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json vitest.config.ts eslint.config.js .prettierrc ./
COPY apps ./apps
COPY packages ./packages
COPY docs ./docs
COPY config ./config
COPY .env.example ./.env.example

RUN corepack enable
RUN corepack pnpm install --frozen-lockfile
RUN corepack pnpm -r run build

ENV MODE=dryrun
ENV DASHBOARD_PORT=8080

CMD ["corepack", "pnpm", "--filter", "@polyarb/trader", "run", "trader"]
