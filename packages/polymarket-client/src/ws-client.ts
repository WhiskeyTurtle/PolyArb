import { WebSocket, type RawData } from "ws";
import { StrictEventEmitter, sleep } from "@polyarb/utils";
import type { FillUpdate, OrderBookSnapshot } from "@polyarb/strategy-core";

export interface WsClientConfig {
  wsBaseUrl: string;
  marketTokenIds: string[];
  userConditionIds: string[];
  creds?: { apiKey: string; secret: string; passphrase: string };
  enableUserStream: boolean;
  reconnectBaseMs: number;
  reconnectMaxMs: number;
}

interface WsEvents {
  orderbook: [OrderBookSnapshot];
  fill: [FillUpdate];
  orderStatus: [
    {
      orderId: string;
      status: string;
      tokenId?: string;
      side?: "BUY" | "SELL";
      timestampMs: number;
      raw: unknown;
    },
  ];
  marketConnected: [];
  userConnected: [];
  wsError: [Error];
}

const parseLevels = (levels: unknown): Array<{ price: number; size: number }> => {
  if (!Array.isArray(levels)) {
    return [];
  }

  return levels
    .map((level) => {
      if (Array.isArray(level) && level.length >= 2) {
        return {
          price: Number(level[0]),
          size: Number(level[1]),
        };
      }
      if (typeof level === "object" && level) {
        const asObj = level as { price?: string | number; size?: string | number };
        return {
          price: Number(asObj.price ?? 0),
          size: Number(asObj.size ?? 0),
        };
      }
      return {
        price: 0,
        size: 0,
      };
    })
    .filter((level) => level.price > 0 && level.size > 0);
};

const asArray = (message: unknown): unknown[] => {
  if (Array.isArray(message)) {
    return message;
  }
  return [message];
};

export class PolymarketWsClient extends StrictEventEmitter<WsEvents> {
  private readonly config: WsClientConfig;

  private marketSocket?: WebSocket;

  private userSocket?: WebSocket;

  private reconnectAttempts = 0;

  private running = false;

  private lastMarketMessageMs = 0;

  public constructor(config: WsClientConfig) {
    super();
    this.config = config;
  }

  public getLastMarketMessageMs(): number {
    return this.lastMarketMessageMs;
  }

  public async start(): Promise<void> {
    this.running = true;
    this.lastMarketMessageMs = Date.now();
    await this.connectMarket();
    if (this.config.enableUserStream) {
      await this.connectUser();
    }
  }

  public stop(): void {
    this.running = false;
    this.marketSocket?.close();
    this.userSocket?.close();
  }

  private async scheduleReconnect(): Promise<void> {
    if (!this.running) {
      return;
    }

    this.reconnectAttempts += 1;
    const backoff = Math.min(
      this.config.reconnectBaseMs * 2 ** this.reconnectAttempts,
      this.config.reconnectMaxMs,
    );
    await sleep(backoff + Math.floor(Math.random() * 100));

    await this.connectMarket();
    if (this.config.enableUserStream) {
      await this.connectUser();
    }
  }

  private async connectMarket(): Promise<void> {
    const ws = new WebSocket(`${this.config.wsBaseUrl.replace(/\/$/, "")}/market`);
    this.marketSocket = ws;

    ws.on("open", () => {
      this.reconnectAttempts = 0;
      ws.send(
        JSON.stringify({
          type: "market",
          assets_ids: this.config.marketTokenIds,
          markets: [],
          initial_dump: true,
        }),
      );
      this.emit("marketConnected");
      this.startPing(ws);
    });

    ws.on("message", (data: RawData) => {
      this.lastMarketMessageMs = Date.now();
      this.handleMarketMessage(data.toString());
    });

    ws.on("error", (error: Error) => {
      this.emit("wsError", error instanceof Error ? error : new Error(String(error)));
    });

    ws.on("close", () => {
      if (this.running) {
        void this.scheduleReconnect();
      }
    });
  }

  private async connectUser(): Promise<void> {
    if (!this.config.creds) {
      return;
    }

    const ws = new WebSocket(`${this.config.wsBaseUrl.replace(/\/$/, "")}/user`);
    this.userSocket = ws;

    ws.on("open", () => {
      ws.send(
        JSON.stringify({
          type: "user",
          markets: this.config.userConditionIds,
          assets_ids: [],
          auth: {
            apiKey: this.config.creds?.apiKey,
            secret: this.config.creds?.secret,
            passphrase: this.config.creds?.passphrase,
          },
          initial_dump: true,
        }),
      );
      this.emit("userConnected");
      this.startPing(ws);
    });

    ws.on("message", (data: RawData) => {
      this.handleUserMessage(data.toString());
    });

    ws.on("error", (error: Error) => {
      this.emit("wsError", error instanceof Error ? error : new Error(String(error)));
    });

    ws.on("close", () => {
      if (this.running) {
        void this.scheduleReconnect();
      }
    });
  }

  private startPing(ws: WebSocket): void {
    const interval = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) {
        clearInterval(interval);
        return;
      }
      ws.send("PING");
    }, 50_000);
  }

  private handleMarketMessage(raw: string): void {
    if (raw === "PONG") {
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }

    for (const message of asArray(parsed)) {
      if (!message || typeof message !== "object") {
        continue;
      }
      const payload = message as {
        asset_id?: string;
        market?: string;
        bids?: unknown;
        asks?: unknown;
        hash?: string;
        timestamp?: string;
        event_type?: string;
      };

      if (!payload.asset_id || (!payload.bids && !payload.asks)) {
        continue;
      }

      const snapshot: OrderBookSnapshot = {
        tokenId: payload.asset_id,
        marketId: payload.market,
        bids: parseLevels(payload.bids),
        asks: parseLevels(payload.asks),
        updatedAtMs: payload.timestamp ? new Date(payload.timestamp).getTime() : Date.now(),
      };
      this.emit("orderbook", snapshot);
    }
  }

  private handleUserMessage(raw: string): void {
    if (raw === "PONG") {
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }

    for (const message of asArray(parsed)) {
      if (!message || typeof message !== "object") {
        continue;
      }
      const payload = message as {
        id?: string;
        order_id?: string;
        token_id?: string;
        asset_id?: string;
        side?: string;
        price?: string | number;
        size?: string | number;
        status?: string;
        match_time?: string;
        event_type?: string;
      };

      const maybeOrderId = String(payload.order_id ?? payload.id ?? "");
      if (!maybeOrderId) {
        continue;
      }

      if (payload.price !== undefined && payload.size !== undefined && (payload.event_type?.includes("trade") ?? true)) {
        const fill: FillUpdate = {
          orderId: maybeOrderId,
          tokenId: String(payload.asset_id ?? payload.token_id ?? ""),
          side: payload.side === "BUY" ? "BUY" : "SELL",
          price: Number(payload.price),
          size: Number(payload.size),
          status: "matched",
          timestampMs: payload.match_time ? new Date(payload.match_time).getTime() : Date.now(),
        };
        if (fill.tokenId) {
          this.emit("fill", fill);
          continue;
        }
      }

      this.emit("orderStatus", {
        orderId: maybeOrderId,
        status: String(payload.status ?? "unknown"),
        tokenId: payload.asset_id ?? payload.token_id,
        side: payload.side === "BUY" ? "BUY" : payload.side === "SELL" ? "SELL" : undefined,
        timestampMs: Date.now(),
        raw: payload,
      });
    }
  }
}
