import {
  bestAsk,
  scoreLinkedCandidates,
  solveMinCostCover,
  type CoverInstrument,
  type TradeIntent,
} from "@polyarb/strategy-core";
import { correlationId, sum } from "@polyarb/utils";
import type { RunnableStrategy, StrategyDependencies } from "./types.js";

interface Cluster {
  id: string;
  marketIds: string[];
}

const buildClusters = (
  markets: Array<{ marketId: string; title: string; endDate: string; family: string }>,
): Cluster[] => {
  const links = scoreLinkedCandidates(
    markets.map((market) => ({
      id: market.marketId,
      title: market.title,
      endDate: market.endDate,
      family: market.family,
    })),
  );

  const clusters: Cluster[] = [];
  const seen = new Set<string>();

  for (const link of links) {
    if (link.score < 0.45) {
      continue;
    }
    const key = [link.a, link.b].sort().join(":");
    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    clusters.push({
      id: `cluster-${key}`,
      marketIds: [link.a, link.b],
    });
  }

  return clusters;
};

export class CombinatorialCoverageStrategy implements RunnableStrategy {
  public readonly name = "combinatorial" as const;

  private readonly deps: StrategyDependencies;

  private readonly persisted = new Map<string, number>();

  public constructor(deps: StrategyDependencies) {
    this.deps = deps;
  }

  public async evaluate(nowMs: number): Promise<TradeIntent[]> {
    const intents: TradeIntent[] = [];
    const markets = this.deps.data
      .getMarkets()
      .filter((market) => market.outcomes.length === 2 && market.active && !market.closed && market.acceptingOrders)
      .map((market) => ({
        ...market,
        family: market.eventSlug || market.eventId,
      }));

    const clusters = buildClusters(
      markets.map((market) => ({
        marketId: market.marketId,
        title: market.title,
        endDate: market.endDate,
        family: market.family,
      })),
    );

    for (const cluster of clusters) {
      const clusterMarkets = markets.filter((market) => cluster.marketIds.includes(market.marketId));
      if (clusterMarkets.length < 2) {
        continue;
      }

      const states: string[] = [];
      const marketCount = clusterMarkets.length;
      for (let mask = 0; mask < 2 ** marketCount; mask += 1) {
        states.push(mask.toString(2).padStart(marketCount, "0"));
      }

      const instruments: CoverInstrument[] = [];
      for (let idx = 0; idx < clusterMarkets.length; idx += 1) {
        const market = clusterMarkets[idx];
        const yes = market.outcomes.find((token) => token.outcome.toLowerCase() === "yes");
        const no = market.outcomes.find((token) => token.outcome.toLowerCase() === "no");
        if (!yes || !no) {
          continue;
        }

        const bookMap = this.deps.data.getBooks([yes.tokenId, no.tokenId]);
        const yesAsk = bestAsk(bookMap.get(yes.tokenId));
        const noAsk = bestAsk(bookMap.get(no.tokenId));

        if (!yesAsk || !noAsk) {
          continue;
        }

        const buildPayout = (positiveWhenBitOne: boolean): Record<string, number> => {
          const payout: Record<string, number> = {};
          for (const state of states) {
            const bit = state[idx] === "1";
            payout[state] = bit === positiveWhenBitOne ? 1 : 0;
          }
          return payout;
        };

        instruments.push({
          id: `${market.marketId}:YES`,
          tokenId: yes.tokenId,
          marketId: market.marketId,
          price: yesAsk.price,
          maxSize: yesAsk.size,
          payoutByState: buildPayout(true),
        });

        instruments.push({
          id: `${market.marketId}:NO`,
          tokenId: no.tokenId,
          marketId: market.marketId,
          price: noAsk.price,
          maxSize: noAsk.size,
          payoutByState: buildPayout(false),
        });
      }

      if (instruments.length < 4) {
        continue;
      }

      const lotSize = Math.min(
        this.deps.config.defaultSize,
        ...instruments.map((instrument) => instrument.maxSize),
      );
      if (lotSize < this.deps.config.minDepth) {
        continue;
      }

      const solve = solveMinCostCover({
        states,
        instruments,
        coverageTarget: lotSize,
        lotSize,
      });

      if (!solve.solutionFound) {
        continue;
      }

      const chosen = solve.positions
        .map((position) => {
          const instrument = instruments.find((item) => item.id === position.instrumentId);
          if (!instrument) {
            return undefined;
          }
          return {
            ...position,
            instrument,
          };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item));

      const uniqueMarkets = new Set(chosen.map((entry) => entry.instrument.marketId));
      if (uniqueMarkets.size < 2) {
        continue;
      }

      const fees = await Promise.all(
        chosen.map((entry) =>
          this.deps.feeModel.estimateFee(entry.instrument.tokenId, "BUY", entry.instrument.price, entry.size),
        ),
      );

      const totalCost =
        solve.totalCost +
        sum(fees) +
        this.deps.config.slippageBuffer +
        this.deps.config.latencyBuffer;
      const edge = 1 - totalCost;

      if (edge < this.deps.config.minEdge) {
        this.persisted.delete(cluster.id);
        continue;
      }

      const seen = (this.persisted.get(cluster.id) ?? 0) + 1;
      this.persisted.set(cluster.id, seen);
      if (seen < this.deps.config.persistenceTicks) {
        continue;
      }

      const intentId = `combo-${correlationId()}`;
      intents.push({
        intentId,
        strategy: this.name,
        correlationId: correlationId(),
        createdAtMs: nowMs,
        eventId: clusterMarkets[0].eventId,
        marketIds: [...uniqueMarkets],
        minExpectedEdge: this.deps.config.minEdge,
        expectedNetCost: totalCost,
        payoutCoverage: lotSize,
        maxDecisionLatencyMs: this.deps.config.maxDecisionLatencyMs,
        maxSlippageTicks: this.deps.config.maxSlippageTicks,
        legs: chosen.map((entry, idx) => ({
          tokenId: entry.instrument.tokenId,
          side: "BUY" as const,
          price: entry.instrument.price,
          size: entry.size,
          tif: "FOK" as const,
          expectedCost: entry.instrument.price * entry.size + fees[idx],
          marketId: entry.instrument.marketId,
        })),
        metadata: {
          pattern: "linked_market_cover",
          cluster: cluster.id,
          states: states.length,
          edge,
        },
      });

      this.persisted.set(cluster.id, 0);
    }

    return intents;
  }
}
