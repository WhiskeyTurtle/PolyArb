import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { startMockFeed } from "./mock-feed.js";

interface EventMarket {
  id: string;
  conditionId: string;
  outcomes: string;
  clobTokenIds: string;
  active: boolean;
  closed: boolean;
  acceptingOrders?: boolean;
}

const findBinaryMarket = async (): Promise<{ marketId: string; tokens: [string, string] }> => {
  const response = await fetch(
    "https://gamma-api.polymarket.com/events?limit=20&offset=0&active=true&closed=false",
    {
      method: "GET",
    },
  );
  if (!response.ok) {
    throw new Error(`failed to fetch events: ${response.status}`);
  }
  const events = (await response.json()) as Array<{ markets: EventMarket[] }>;

  for (const event of events) {
    for (const market of event.markets ?? []) {
      if (!market.active || market.closed) {
        continue;
      }
      const outcomes = JSON.parse(market.outcomes ?? "[]") as string[];
      const tokenIds = JSON.parse(market.clobTokenIds ?? "[]") as string[];
      if (outcomes.length === 2 && tokenIds.length === 2) {
        return {
          marketId: String(market.id),
          tokens: [String(tokenIds[0]), String(tokenIds[1])],
        };
      }
    }
  }

  throw new Error("no active binary market found for smoke test");
};

const { marketId, tokens } = await findBinaryMarket();
const mock = await startMockFeed(19091, tokens);

const child = spawn(
  "corepack",
  [
    "pnpm",
    "--filter",
    "@polyarb/trader",
    "run",
    "trader",
    "--mode",
    "dryrun",
    "--markets",
    marketId,
  ],
  {
    stdio: "inherit",
    shell: true,
    env: {
      ...process.env,
      MODE: "dryrun",
      DB_PATH: "./data/smoke-test.db",
      POLY_CLOB_WS_URL: mock.marketWsUrl,
      POLY_CLOB_REST_URL: "https://clob.polymarket.com",
      POLY_GAMMA_URL: "https://gamma-api.polymarket.com",
      ENABLE_USER_WS: "false",
      STRATEGY_CADENCE_MS: "300",
      PERSISTENCE_TICKS: "1",
      DEFAULT_SIZE: "5",
      MIN_DEPTH: "1",
      MIN_EDGE: "0.001",
    },
  },
);

await sleep(30_000);
child.kill("SIGTERM");
await mock.stop();
