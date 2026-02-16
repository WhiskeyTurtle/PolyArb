import { WebSocketServer } from "ws";

export interface MockFeedServer {
  stop(): Promise<void>;
  marketWsUrl: string;
}

const makeBook = (tokenId: string, basePrice: number) => ({
  asset_id: tokenId,
  market: `mock-${tokenId}`,
  bids: [{ price: (basePrice - 0.01).toFixed(3), size: "50" }],
  asks: [{ price: basePrice.toFixed(3), size: "50" }],
  timestamp: new Date().toISOString(),
});

export const startMockFeed = async (port = 19091, tokenIds: string[] = ["token-yes", "token-no"]): Promise<MockFeedServer> => {
  const wss = new WebSocketServer({ port });

  wss.on("connection", (socket, req) => {
    const isMarket = req.url?.endsWith("/market");

    socket.on("message", (raw) => {
      const message = raw.toString();
      if (message === "PING") {
        socket.send("PONG");
        return;
      }

      if (!isMarket) {
        return;
      }

      const baseYes = 0.48 + Math.random() * 0.01;
      const baseNo = 0.49 + Math.random() * 0.01;
      socket.send(JSON.stringify([makeBook(tokenIds[0], baseYes), makeBook(tokenIds[1], baseNo)]));
    });

    if (isMarket) {
      const interval = setInterval(() => {
        if (socket.readyState !== socket.OPEN) {
          clearInterval(interval);
          return;
        }
        const baseYes = 0.48 + Math.random() * 0.01;
        const baseNo = 0.49 + Math.random() * 0.01;
        socket.send(JSON.stringify([makeBook(tokenIds[0], baseYes), makeBook(tokenIds[1], baseNo)]));
      }, 300);
    }
  });

  return {
    marketWsUrl: `ws://127.0.0.1:${port}`,
    stop: async () => {
      await new Promise<void>((resolve, reject) => {
        wss.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });
    },
  };
};
