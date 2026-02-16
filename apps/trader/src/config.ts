import { config as loadDotenv } from "dotenv";
import { z } from "zod";

loadDotenv();

const parseCsv = (input: string | undefined): string[] =>
  input
    ?.split(",")
    .map((value) => value.trim())
    .filter((value) => value.length > 0) ?? [];

const envSchema = z.object({
  MODE: z.enum(["dryrun", "live"]).default("dryrun"),
  LOG_LEVEL: z.string().default("info"),
  LOG_PRETTY: z.string().default("true"),
  DB_PATH: z.string().default("./data/trader.db"),
  METRICS_PORT: z.string().default("9464"),
  DASHBOARD_PORT: z.string().default("8080"),
  STRATEGY_CADENCE_MS: z.string().default("300"),
  METADATA_SYNC_MINUTES: z.string().default("5"),
  POLY_CLOB_REST_URL: z.string().default("https://clob.polymarket.com"),
  POLY_CLOB_WS_URL: z.string().default("wss://ws-subscriptions-clob.polymarket.com/ws"),
  POLY_GAMMA_URL: z.string().default("https://gamma-api.polymarket.com"),
  POLY_CHAIN_ID: z.string().default("137"),
  POLY_SIGNATURE_TYPE: z.string().default("1"),
  POLY_FUNDER_ADDRESS: z.string().optional(),
  WALLET_PRIVATE_KEY: z.string().optional(),
  CLOB_API_KEY: z.string().optional(),
  CLOB_API_SECRET: z.string().optional(),
  CLOB_API_PASSPHRASE: z.string().optional(),
  ALERT_WEBHOOK_URL: z.string().optional(),
  ENABLE_USER_WS: z.string().default("true"),
  INITIAL_CAPITAL_USDC: z.string().default("1000"),
  MARKET_ALLOWLIST: z.string().optional(),
  TOKEN_ALLOWLIST: z.string().optional(),
  INCLUDE_PLACEHOLDER_OUTCOMES: z.string().default("false"),
  MIN_EDGE: z.string().default("0.01"),
  MIN_DEPTH: z.string().default("5"),
  DEFAULT_SIZE: z.string().default("5"),
  PERSISTENCE_TICKS: z.string().default("3"),
  SLIPPAGE_BUFFER: z.string().default("0.002"),
  LATENCY_BUFFER: z.string().default("0.001"),
  MAX_SLIPPAGE_TICKS: z.string().default("3"),
  MAX_DECISION_LATENCY_MS: z.string().default("250"),
  INTENT_TIMEOUT_MS: z.string().default("2500"),
  UNWIND_TIMEOUT_MS: z.string().default("2500"),
  PREFER_BATCH_SUBMISSION: z.string().default("true"),
  MAX_NOTIONAL_PER_MARKET: z.string().default("500"),
  MAX_NOTIONAL_PER_EVENT: z.string().default("1000"),
  MAX_OPEN_ORDERS_PER_TOKEN: z.string().default("3"),
  MAX_NET_DIRECTIONAL_EXPOSURE_PER_EVENT: z.string().default("400"),
  MAX_MARKET_CONCENTRATION_PCT: z.string().default("0.2"),
  DAILY_MAX_LOSS: z.string().default("200"),
  ROLLING_MAX_DRAWDOWN: z.string().default("250"),
  STALE_FEED_SECONDS: z.string().default("10"),
  MAX_PARTIAL_INCIDENTS: z.string().default("4"),
  MAX_REPEATED_429: z.string().default("8"),
  MAX_WS_INSTABILITY: z.string().default("8"),
  KILL_SWITCH_PATH: z.string().default("./KILL_SWITCH"),
  RATE_PUBLIC_CAPACITY: z.string().default("15"),
  RATE_PUBLIC_REFILL: z.string().default("15"),
  RATE_PRIVATE_CAPACITY: z.string().default("10"),
  RATE_PRIVATE_REFILL: z.string().default("8"),
  RATE_GAMMA_CAPACITY: z.string().default("20"),
  RATE_GAMMA_REFILL: z.string().default("15"),
});

export interface TraderCliOptions {
  mode?: "dryrun" | "live";
  markets?: string;
  tokens?: string;
  mockFeed?: boolean;
  listMarkets?: boolean;
}

export interface TraderConfig {
  mode: "dryrun" | "live";
  log: {
    level: string;
    pretty: boolean;
  };
  dbPath: string;
  metricsPort: number;
  dashboardPort: number;
  strategyCadenceMs: number;
  metadataSyncMinutes: number;
  client: {
    clobRestUrl: string;
    clobWsUrl: string;
    gammaUrl: string;
    chainId: 137 | 80002;
    signatureType: number;
    funderAddress?: string;
    walletPrivateKey?: string;
    apiKey?: string;
    apiSecret?: string;
    apiPassphrase?: string;
    enableUserWs: boolean;
    rateLimit: {
      publicCapacity: number;
      publicRefillPerSecond: number;
      privateCapacity: number;
      privateRefillPerSecond: number;
      gammaCapacity: number;
      gammaRefillPerSecond: number;
    };
  };
  capital: number;
  allowlist: {
    markets: string[];
    tokens: string[];
  };
  strategies: {
    includePlaceholderOutcomes: boolean;
    minEdge: number;
    minDepth: number;
    defaultSize: number;
    persistenceTicks: number;
    slippageBuffer: number;
    latencyBuffer: number;
    maxSlippageTicks: number;
    maxDecisionLatencyMs: number;
  };
  execution: {
    intentTimeoutMs: number;
    unwindTimeoutMs: number;
    preferBatchSubmission: boolean;
  };
  risk: {
    maxNotionalPerMarket: number;
    maxNotionalPerEvent: number;
    maxOpenOrdersPerToken: number;
    maxNetDirectionalExposurePerEvent: number;
    maxMarketConcentrationPct: number;
    dailyMaxLoss: number;
    rollingMaxDrawdown: number;
    staleFeedSeconds: number;
    maxPartialIncidents: number;
    maxRepeated429: number;
    maxWsInstability: number;
    killSwitchPath: string;
  };
  alertWebhookUrl?: string;
  mockFeed: boolean;
  listMarkets: boolean;
}

const bool = (value: string): boolean => value.toLowerCase() === "true";

export const loadConfig = (cli: TraderCliOptions): TraderConfig => {
  const parsed = envSchema.parse(process.env);
  const mode = cli.mode ?? parsed.MODE;
  const chainId = Number(parsed.POLY_CHAIN_ID) as 137 | 80002;

  return {
    mode,
    log: {
      level: parsed.LOG_LEVEL,
      pretty: bool(parsed.LOG_PRETTY),
    },
    dbPath: parsed.DB_PATH,
    metricsPort: Number(parsed.METRICS_PORT),
    dashboardPort: Number(parsed.DASHBOARD_PORT),
    strategyCadenceMs: Number(parsed.STRATEGY_CADENCE_MS),
    metadataSyncMinutes: Number(parsed.METADATA_SYNC_MINUTES),
    client: {
      clobRestUrl: parsed.POLY_CLOB_REST_URL,
      clobWsUrl: parsed.POLY_CLOB_WS_URL,
      gammaUrl: parsed.POLY_GAMMA_URL,
      chainId,
      signatureType: Number(parsed.POLY_SIGNATURE_TYPE),
      funderAddress: parsed.POLY_FUNDER_ADDRESS,
      walletPrivateKey: parsed.WALLET_PRIVATE_KEY,
      apiKey: parsed.CLOB_API_KEY,
      apiSecret: parsed.CLOB_API_SECRET,
      apiPassphrase: parsed.CLOB_API_PASSPHRASE,
      enableUserWs: bool(parsed.ENABLE_USER_WS),
      rateLimit: {
        publicCapacity: Number(parsed.RATE_PUBLIC_CAPACITY),
        publicRefillPerSecond: Number(parsed.RATE_PUBLIC_REFILL),
        privateCapacity: Number(parsed.RATE_PRIVATE_CAPACITY),
        privateRefillPerSecond: Number(parsed.RATE_PRIVATE_REFILL),
        gammaCapacity: Number(parsed.RATE_GAMMA_CAPACITY),
        gammaRefillPerSecond: Number(parsed.RATE_GAMMA_REFILL),
      },
    },
    capital: Number(parsed.INITIAL_CAPITAL_USDC),
    allowlist: {
      markets: cli.markets ? parseCsv(cli.markets) : parseCsv(parsed.MARKET_ALLOWLIST),
      tokens: cli.tokens ? parseCsv(cli.tokens) : parseCsv(parsed.TOKEN_ALLOWLIST),
    },
    strategies: {
      includePlaceholderOutcomes: bool(parsed.INCLUDE_PLACEHOLDER_OUTCOMES),
      minEdge: Number(parsed.MIN_EDGE),
      minDepth: Number(parsed.MIN_DEPTH),
      defaultSize: Number(parsed.DEFAULT_SIZE),
      persistenceTicks: Number(parsed.PERSISTENCE_TICKS),
      slippageBuffer: Number(parsed.SLIPPAGE_BUFFER),
      latencyBuffer: Number(parsed.LATENCY_BUFFER),
      maxSlippageTicks: Number(parsed.MAX_SLIPPAGE_TICKS),
      maxDecisionLatencyMs: Number(parsed.MAX_DECISION_LATENCY_MS),
    },
    execution: {
      intentTimeoutMs: Number(parsed.INTENT_TIMEOUT_MS),
      unwindTimeoutMs: Number(parsed.UNWIND_TIMEOUT_MS),
      preferBatchSubmission: bool(parsed.PREFER_BATCH_SUBMISSION),
    },
    risk: {
      maxNotionalPerMarket: Number(parsed.MAX_NOTIONAL_PER_MARKET),
      maxNotionalPerEvent: Number(parsed.MAX_NOTIONAL_PER_EVENT),
      maxOpenOrdersPerToken: Number(parsed.MAX_OPEN_ORDERS_PER_TOKEN),
      maxNetDirectionalExposurePerEvent: Number(parsed.MAX_NET_DIRECTIONAL_EXPOSURE_PER_EVENT),
      maxMarketConcentrationPct: Number(parsed.MAX_MARKET_CONCENTRATION_PCT),
      dailyMaxLoss: Number(parsed.DAILY_MAX_LOSS),
      rollingMaxDrawdown: Number(parsed.ROLLING_MAX_DRAWDOWN),
      staleFeedSeconds: Number(parsed.STALE_FEED_SECONDS),
      maxPartialIncidents: Number(parsed.MAX_PARTIAL_INCIDENTS),
      maxRepeated429: Number(parsed.MAX_REPEATED_429),
      maxWsInstability: Number(parsed.MAX_WS_INSTABILITY),
      killSwitchPath: parsed.KILL_SWITCH_PATH,
    },
    alertWebhookUrl: parsed.ALERT_WEBHOOK_URL,
    mockFeed: cli.mockFeed ?? false,
    listMarkets: cli.listMarkets ?? false,
  };
};
