import { bestAsk } from "@polyarb/strategy-core";
import type { TradeIntent } from "@polyarb/strategy-core";
import { correlationId } from "@polyarb/utils";
import type { RunnableStrategy, StrategyDependencies } from "./types.js";

const findOutcomeToken = (market: { outcomes: Array<{ tokenId: string; outcome: string }> }, target: string) =>
  market.outcomes.find((token) => token.outcome.trim().toLowerCase() === target.toLowerCase());

export class BinaryParityStrategy implements RunnableStrategy {
  public readonly name = "parity" as const;

  private readonly deps: StrategyDependencies;

  private readonly persisted = new Map<string, number>();

  public constructor(deps: StrategyDependencies) {
    this.deps = deps;
  }

  public async evaluate(nowMs: number): Promise<TradeIntent[]> {
    const intents: TradeIntent[] = [];
    const markets = this.deps.data
      .getMarkets()
      .filter((market) => market.outcomes.length === 2 && market.active && !market.closed && market.acceptingOrders);

    for (const market of markets) {
      const yes = findOutcomeToken(market, "yes");
      const no = findOutcomeToken(market, "no");
      if (!yes || !no) {
        continue;
      }

      const books = this.deps.data.getBooks([yes.tokenId, no.tokenId]);
      const yesBook = books.get(yes.tokenId);
      const noBook = books.get(no.tokenId);
      if (!yesBook || !noBook) {
        continue;
      }

      const askYes = bestAsk(yesBook);
      const askNo = bestAsk(noBook);
      if (!askYes || !askNo) {
        continue;
      }

      const size = Math.min(this.deps.config.defaultSize, askYes.size, askNo.size);
      if (size < this.deps.config.minDepth) {
        continue;
      }

      const feeYes = await this.deps.feeModel.estimateFee(yes.tokenId, "BUY", askYes.price, size);
      const feeNo = await this.deps.feeModel.estimateFee(no.tokenId, "BUY", askNo.price, size);
      const cost = askYes.price + askNo.price;
      const totalCosts = feeYes + feeNo + this.deps.config.slippageBuffer + this.deps.config.latencyBuffer;
      const netCost = cost + totalCosts;
      const edge = 1 - netCost;

      if (edge < this.deps.config.minEdge) {
        this.persisted.delete(market.marketId);
        continue;
      }

      const seen = (this.persisted.get(market.marketId) ?? 0) + 1;
      this.persisted.set(market.marketId, seen);
      if (seen < this.deps.config.persistenceTicks) {
        continue;
      }

      const intentId = `parity-${correlationId()}`;
      intents.push({
        intentId,
        strategy: this.name,
        correlationId: correlationId(),
        createdAtMs: nowMs,
        eventId: market.eventId,
        marketIds: [market.marketId],
        minExpectedEdge: this.deps.config.minEdge,
        expectedNetCost: netCost * size,
        payoutCoverage: size,
        maxDecisionLatencyMs: this.deps.config.maxDecisionLatencyMs,
        maxSlippageTicks: this.deps.config.maxSlippageTicks,
        legs: [
          {
            tokenId: yes.tokenId,
            side: "BUY",
            price: askYes.price,
            size,
            tif: "FOK",
            expectedCost: askYes.price * size + feeYes,
            marketId: market.marketId,
            conditionId: market.conditionId,
          },
          {
            tokenId: no.tokenId,
            side: "BUY",
            price: askNo.price,
            size,
            tif: "FOK",
            expectedCost: askNo.price * size + feeNo,
            marketId: market.marketId,
            conditionId: market.conditionId,
          },
        ],
        metadata: {
          pattern: "yes_plus_no_lt_one",
          edge,
        },
      });

      this.persisted.set(market.marketId, 0);
    }

    return intents;
  }
}
