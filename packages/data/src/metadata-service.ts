import type { MarketDefinition, EventDefinition, MarketToken } from "@polyarb/strategy-core";
import type { TradingRepository } from "./repository.js";

export interface GammaClient {
  fetchEvents(limit: number, offset: number): Promise<any[]>;
}

const parseJsonArray = <T>(value: string | T[]): T[] => {
  if (Array.isArray(value)) {
    return value;
  }
  try {
    return JSON.parse(value) as T[];
  } catch {
    return [];
  }
};

const detectPlaceholder = (outcome: string): boolean => {
  const normalized = outcome.trim().toLowerCase();
  return normalized === "other" || normalized.includes("placeholder") || normalized.includes("none of the above");
};

export class MarketMetadataService {
  private readonly gammaClient: GammaClient;

  private readonly repo: TradingRepository;

  public constructor(gammaClient: GammaClient, repo: TradingRepository) {
    this.gammaClient = gammaClient;
    this.repo = repo;
  }

  public async syncAll(limit = 50): Promise<{ events: number; markets: number }> {
    let offset = 0;
    let eventsCount = 0;
    let marketsCount = 0;

    while (true) {
      const events = await this.gammaClient.fetchEvents(limit, offset);
      if (events.length === 0) {
        break;
      }

      for (const eventRaw of events) {
        const eventId = String(eventRaw.id);
        const event: EventDefinition = {
          eventId,
          slug: String(eventRaw.slug ?? ""),
          title: String(eventRaw.title ?? eventRaw.ticker ?? ""),
          endDate: String(eventRaw.endDate ?? new Date().toISOString()),
          enableNegRisk: Boolean(eventRaw.enableNegRisk ?? eventRaw.negRisk ?? false),
          negRiskAugmented: Boolean(eventRaw.negRiskAugmented ?? false),
          markets: [],
        };

        this.repo.upsertEvent(event);
        eventsCount += 1;

        const marketsRaw = Array.isArray(eventRaw.markets) ? eventRaw.markets : [];
        for (const marketRaw of marketsRaw) {
          const tokenIds = parseJsonArray<string>(marketRaw.clobTokenIds ?? "[]");
          const outcomes = parseJsonArray<string>(marketRaw.outcomes ?? "[]");
          const tokens: MarketToken[] = tokenIds.map((tokenId, idx) => ({
            tokenId: String(tokenId),
            outcome: outcomes[idx] ?? `Outcome ${idx + 1}`,
            isPlaceholder: detectPlaceholder(outcomes[idx] ?? ""),
          }));

          const market: MarketDefinition = {
            marketId: String(marketRaw.id),
            eventId,
            conditionId: String(marketRaw.conditionId ?? ""),
            slug: String(marketRaw.slug ?? ""),
            title: String(marketRaw.question ?? marketRaw.slug ?? ""),
            endDate: String(marketRaw.endDate ?? event.endDate),
            eventTitle: event.title,
            eventSlug: event.slug,
            outcomes: tokens,
            negRisk: Boolean(marketRaw.negRisk ?? false),
            negRiskAugmented: Boolean(eventRaw.negRiskAugmented ?? marketRaw.negRiskAugmented ?? false),
            active: Boolean(marketRaw.active ?? true),
            closed: Boolean(marketRaw.closed ?? false),
            acceptingOrders: Boolean(marketRaw.acceptingOrders ?? true),
          };

          this.repo.upsertMarket(market);
          marketsCount += 1;
        }
      }

      if (events.length < limit) {
        break;
      }
      offset += limit;
    }

    return { events: eventsCount, markets: marketsCount };
  }
}
