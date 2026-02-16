import axios from "axios";
import type { GammaMarketEvent } from "./types.js";

export class PolymarketGammaClient {
  private readonly gammaUrl: string;

  public constructor(gammaUrl: string) {
    this.gammaUrl = gammaUrl.replace(/\/$/, "");
  }

  public async fetchEvents(limit: number, offset: number): Promise<GammaMarketEvent[]> {
    const response = await axios.get<GammaMarketEvent[]>(`${this.gammaUrl}/events`, {
      params: {
        limit,
        offset,
        closed: false,
        active: true,
      },
      timeout: 10_000,
    });
    return response.data;
  }
}
