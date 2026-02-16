import { describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { PolymarketWsClient } from "../../../packages/polymarket-client/src/ws-client.js";

const waitFor = async <T>(fn: () => T | undefined, timeoutMs: number): Promise<T> => {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = fn();
    if (value !== undefined) {
      return value;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("timeout");
};

describe("dryrun websocket integration", () => {
  it("receives and parses market orderbook updates", async () => {
    const port = 19112;
    const server = new WebSocketServer({ port });

    server.on("connection", (socket, req) => {
      if (!req.url?.endsWith("/market")) {
        return;
      }

      socket.on("message", () => {
        socket.send(
          JSON.stringify([
            {
              asset_id: "token-1",
              market: "market-1",
              bids: [{ price: "0.48", size: "20" }],
              asks: [{ price: "0.50", size: "20" }],
              timestamp: new Date().toISOString(),
            },
          ]),
        );
      });
    });

    const client = new PolymarketWsClient({
      wsBaseUrl: `ws://127.0.0.1:${port}`,
      marketTokenIds: ["token-1"],
      userConditionIds: [],
      enableUserStream: false,
      reconnectBaseMs: 50,
      reconnectMaxMs: 200,
    });

    let lastBook: { tokenId: string; bids: number; asks: number } | undefined;
    client.on("orderbook", (book) => {
      lastBook = {
        tokenId: book.tokenId,
        bids: book.bids.length,
        asks: book.asks.length,
      };
    });

    await client.start();

    const parsed = await waitFor(() => lastBook, 2_000);
    expect(parsed.tokenId).toBe("token-1");
    expect(parsed.bids).toBe(1);
    expect(parsed.asks).toBe(1);

    client.stop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
});
