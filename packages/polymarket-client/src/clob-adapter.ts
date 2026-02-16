import axios from "axios";
import { Wallet } from "@ethersproject/wallet";
import {
  ClobClient,
  OrderType,
  Side,
  type ApiKeyCreds,
  type OrderBookSummary,
  type PostOrdersArgs,
} from "@polymarket/clob-client";
import { EndpointRateLimiter, TemporaryApiError, withRetry } from "@polyarb/utils";
import type { FillUpdate, TradeLeg } from "@polyarb/strategy-core";
import type {
  CancelOrderResult,
  PlaceOrderResult,
  PolymarketClientConfig,
  TradingClient,
  GammaMarketEvent,
} from "./types.js";

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

const isRetryable = (error: unknown): boolean => {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    return typeof status === "number" && RETRYABLE_STATUS.has(status);
  }
  return false;
};

const toOrderType = (tif: "FOK" | "FAK" | "GTC"): OrderType => {
  if (tif === "FOK") {
    return OrderType.FOK;
  }
  if (tif === "FAK") {
    return OrderType.FAK;
  }
  return OrderType.GTC;
};

export class PolymarketClobAdapter implements TradingClient {
  private readonly config: PolymarketClientConfig;

  private readonly limiter: EndpointRateLimiter;

  private readonly gammaAxios;

  private clob?: ClobClient;

  private creds?: ApiKeyCreds;

  public constructor(config: PolymarketClientConfig) {
    this.config = config;
    this.limiter = new EndpointRateLimiter({
      public: {
        capacity: config.rateLimit.publicCapacity,
        refillPerSecond: config.rateLimit.publicRefillPerSecond,
      },
      private: {
        capacity: config.rateLimit.privateCapacity,
        refillPerSecond: config.rateLimit.privateRefillPerSecond,
      },
      gamma: {
        capacity: config.rateLimit.gammaCapacity,
        refillPerSecond: config.rateLimit.gammaRefillPerSecond,
      },
    });

    this.gammaAxios = axios.create({
      baseURL: this.config.gammaUrl,
      timeout: 10_000,
    });
  }

  public async init(): Promise<void> {
    const restUrl = this.config.clobRestUrl;
    const chainId = this.config.auth.chainId;

    if (!this.config.auth.walletPrivateKey) {
      this.clob = new ClobClient(restUrl, chainId);
      return;
    }

    const signer = new Wallet(this.config.auth.walletPrivateKey);

    if (this.config.mode === "live") {
      if (this.config.auth.apiKey && this.config.auth.apiSecret && this.config.auth.apiPassphrase) {
        this.creds = {
          key: this.config.auth.apiKey,
          secret: this.config.auth.apiSecret,
          passphrase: this.config.auth.apiPassphrase,
        };
      } else {
        const l1Client = new ClobClient(restUrl, chainId, signer);
        this.creds = await withRetry(
          async () => l1Client.createOrDeriveApiKey(),
          {
            maxAttempts: 5,
            baseDelayMs: 500,
            maxDelayMs: 5_000,
            jitterMs: 200,
            shouldRetry: isRetryable,
          },
        );
      }
    } else if (this.config.auth.apiKey && this.config.auth.apiSecret && this.config.auth.apiPassphrase) {
      this.creds = {
        key: this.config.auth.apiKey,
        secret: this.config.auth.apiSecret,
        passphrase: this.config.auth.apiPassphrase,
      };
    }

    this.clob = new ClobClient(
      restUrl,
      chainId,
      signer,
      this.creds,
      this.config.auth.signatureType,
      this.config.auth.funderAddress,
    );
  }

  public isLive(): boolean {
    return this.config.mode === "live";
  }

  public getUserApiCreds(): { apiKey: string; secret: string; passphrase: string } | undefined {
    if (!this.creds) {
      return undefined;
    }
    return {
      apiKey: this.creds.key,
      secret: this.creds.secret,
      passphrase: this.creds.passphrase,
    };
  }

  private ensureClob(): ClobClient {
    if (!this.clob) {
      throw new Error("clob client not initialized");
    }
    return this.clob;
  }

  public async getOrderBook(tokenId: string): Promise<OrderBookSummary> {
    await this.limiter.acquire("public");
    const clob = this.ensureClob();
    return withRetry(
      async () => clob.getOrderBook(tokenId),
      {
        maxAttempts: 5,
        baseDelayMs: 200,
        maxDelayMs: 3_000,
        jitterMs: 100,
        shouldRetry: isRetryable,
      },
    );
  }

  public async getFeeRateBps(tokenId: string): Promise<number | undefined> {
    await this.limiter.acquire("public");
    const clob = this.ensureClob();
    try {
      const fee = await withRetry(
        async () => clob.getFeeRateBps(tokenId),
        {
          maxAttempts: 3,
          baseDelayMs: 250,
          maxDelayMs: 2_000,
          jitterMs: 100,
          shouldRetry: isRetryable,
        },
      );
      return fee;
    } catch {
      // Phase 1 fee fallback is zero if endpoint/rate is unavailable.
      return undefined;
    }
  }

  public async placeOrder(leg: TradeLeg, correlationId: string): Promise<PlaceOrderResult> {
    if (this.config.mode === "dryrun") {
      const pseudoId = `dry-${correlationId}-${leg.tokenId}-${Date.now()}`;
      return {
        orderId: pseudoId,
        status: "simulated",
        raw: {
          pseudoId,
          side: leg.side,
          tokenId: leg.tokenId,
          price: leg.price,
          size: leg.size,
        },
      };
    }

    const clob = this.ensureClob();
    await this.limiter.acquire("private");

    const tickSize = await clob.getTickSize(leg.tokenId);
    const negRisk = await clob.getNegRisk(leg.tokenId);

    const order = await clob.createOrder(
      {
        tokenID: leg.tokenId,
        side: leg.side === "BUY" ? Side.BUY : Side.SELL,
        price: leg.price,
        size: leg.size,
      },
      {
        tickSize,
        negRisk,
      },
    );

    const response = await withRetry(
      async () => clob.postOrder(order, toOrderType(leg.tif)),
      {
        maxAttempts: 5,
        baseDelayMs: 200,
        maxDelayMs: 3_000,
        jitterMs: 100,
        shouldRetry: isRetryable,
      },
    );

    const responseOrderId = response.orderID ?? response.orderId ?? response.id;
    if (!responseOrderId) {
      throw new TemporaryApiError("missing order ID in response");
    }
    const orderId = String(responseOrderId);

    return {
      orderId,
      status: String(response.status ?? "submitted"),
      raw: response,
    };
  }

  public async placeOrdersBatch(legs: TradeLeg[], correlationId: string): Promise<PlaceOrderResult[]> {
    if (legs.length === 0) {
      return [];
    }

    if (this.config.mode === "dryrun") {
      return legs.map((leg, index) => ({
        orderId: `dry-batch-${correlationId}-${index}-${Date.now()}`,
        status: "simulated",
        raw: leg,
      }));
    }

    const clob = this.ensureClob();
    await this.limiter.acquire("private");

    const payload: PostOrdersArgs[] = [];
    for (const leg of legs) {
      const tickSize = await clob.getTickSize(leg.tokenId);
      const negRisk = await clob.getNegRisk(leg.tokenId);
      const order = await clob.createOrder(
        {
          tokenID: leg.tokenId,
          side: leg.side === "BUY" ? Side.BUY : Side.SELL,
          price: leg.price,
          size: leg.size,
        },
        {
          tickSize,
          negRisk,
        },
      );

      payload.push({
        order,
        orderType: toOrderType(leg.tif),
      });
    }

    // TODO(polymarket-client): Confirm batch endpoint guarantees on all-or-none semantics server-side.
    const response = await withRetry(
      async () => clob.postOrders(payload),
      {
        maxAttempts: 5,
        baseDelayMs: 250,
        maxDelayMs: 3_000,
        jitterMs: 100,
        shouldRetry: isRetryable,
      },
    );

    const asArray = Array.isArray(response) ? response : [response];
    return asArray.map((entry, idx) => ({
      orderId: String(entry.orderID ?? entry.orderId ?? entry.id ?? `batch-${correlationId}-${idx}`),
      status: String(entry.status ?? "submitted"),
      raw: entry,
    }));
  }

  public async cancelOrder(orderId: string): Promise<CancelOrderResult> {
    const clob = this.ensureClob();
    if (this.config.mode === "dryrun") {
      return { success: true, raw: { orderId, simulated: true } };
    }

    await this.limiter.acquire("private");
    const response = await withRetry(
      async () => clob.cancelOrder({ orderID: orderId }),
      {
        maxAttempts: 5,
        baseDelayMs: 200,
        maxDelayMs: 3_000,
        jitterMs: 100,
        shouldRetry: isRetryable,
      },
    );

    return {
      success: !response.error,
      raw: response,
    };
  }

  public async cancelAll(): Promise<void> {
    const clob = this.ensureClob();
    if (this.config.mode === "dryrun") {
      return;
    }
    await this.limiter.acquire("private");
    await withRetry(
      async () => {
        await clob.cancelAll();
      },
      {
        maxAttempts: 5,
        baseDelayMs: 300,
        maxDelayMs: 5_000,
        jitterMs: 150,
        shouldRetry: isRetryable,
      },
    );
  }

  public async fetchRecentFills(limit = 100): Promise<FillUpdate[]> {
    const clob = this.ensureClob();
    if (!this.creds) {
      return [];
    }

    await this.limiter.acquire("private");
    const trades = await withRetry(
      async () => clob.getTrades(undefined, true),
      {
        maxAttempts: 4,
        baseDelayMs: 300,
        maxDelayMs: 3_000,
        jitterMs: 100,
        shouldRetry: isRetryable,
      },
    );

    return trades
      .slice(0, limit)
      .map((trade) => ({
        orderId: String(trade.taker_order_id ?? trade.id),
        tokenId: String(trade.asset_id),
        side: trade.side === "BUY" ? "BUY" : "SELL",
        price: Number(trade.price),
        size: Number(trade.size),
        status: "matched" as const,
        timestampMs: new Date(trade.match_time).getTime(),
      }));
  }

  public async fetchEvents(limit: number, offset: number): Promise<GammaMarketEvent[]> {
    await this.limiter.acquire("gamma");
    const response = await withRetry(
      async () =>
        this.gammaAxios.get<GammaMarketEvent[]>("/events", {
          params: {
            limit,
            offset,
            active: true,
            closed: false,
          },
        }),
      {
        maxAttempts: 5,
        baseDelayMs: 300,
        maxDelayMs: 4_000,
        jitterMs: 150,
        shouldRetry: isRetryable,
      },
    );

    return response.data;
  }

  public async fetchMarketByCondition(conditionId: string): Promise<any> {
    await this.limiter.acquire("public");
    const clob = this.ensureClob();
    return withRetry(
      async () => clob.getMarket(conditionId),
      {
        maxAttempts: 4,
        baseDelayMs: 250,
        maxDelayMs: 2_500,
        jitterMs: 100,
        shouldRetry: isRetryable,
      },
    );
  }
}
