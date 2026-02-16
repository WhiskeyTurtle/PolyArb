import type { OrderBookSummary } from "@polymarket/clob-client";
import type { FillUpdate, TradeLeg } from "@polyarb/strategy-core";

export interface PolymarketAuthConfig {
  walletPrivateKey?: string;
  funderAddress?: string;
  signatureType: number;
  chainId: 137 | 80002;
  apiKey?: string;
  apiSecret?: string;
  apiPassphrase?: string;
}

export interface PolymarketClientConfig {
  mode: "dryrun" | "live";
  clobRestUrl: string;
  clobWsUrl: string;
  gammaUrl: string;
  auth: PolymarketAuthConfig;
  rateLimit: {
    publicCapacity: number;
    publicRefillPerSecond: number;
    privateCapacity: number;
    privateRefillPerSecond: number;
    gammaCapacity: number;
    gammaRefillPerSecond: number;
  };
}

export interface PlaceOrderResult {
  orderId: string;
  status: string;
  raw: unknown;
}

export interface CancelOrderResult {
  success: boolean;
  raw: unknown;
}

export interface GammaMarketEvent {
  id: string;
  slug: string;
  title: string;
  endDate: string;
  markets: unknown[];
}

export interface TradingClient {
  init(): Promise<void>;
  isLive(): boolean;
  getOrderBook(tokenId: string): Promise<OrderBookSummary>;
  getFeeRateBps(tokenId: string): Promise<number | undefined>;
  placeOrder(leg: TradeLeg, correlationId: string): Promise<PlaceOrderResult>;
  placeOrdersBatch(legs: TradeLeg[], correlationId: string): Promise<PlaceOrderResult[]>;
  cancelOrder(orderId: string): Promise<CancelOrderResult>;
  cancelAll(): Promise<void>;
  fetchRecentFills(limit?: number): Promise<FillUpdate[]>;
  fetchEvents(limit: number, offset: number): Promise<GammaMarketEvent[]>;
  fetchMarketByCondition(conditionId: string): Promise<any>;
  getUserApiCreds(): { apiKey: string; secret: string; passphrase: string } | undefined;
}
