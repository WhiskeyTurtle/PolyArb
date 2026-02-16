export interface FeeModel {
  estimateFee(tokenId: string, side: "BUY" | "SELL", price: number, size: number): Promise<number>;
}

export class ZeroFeeModel implements FeeModel {
  public async estimateFee(
    _tokenId: string,
    _side: "BUY" | "SELL",
    _price: number,
    _size: number,
  ): Promise<number> {
    return 0;
  }
}

export interface FeeRateProvider {
  getFeeRateBps(tokenId: string): Promise<number | undefined>;
}

export class ApiFeeModel implements FeeModel {
  private readonly provider: FeeRateProvider;

  public constructor(provider: FeeRateProvider) {
    this.provider = provider;
  }

  public async estimateFee(tokenId: string, side: "BUY" | "SELL", price: number, size: number): Promise<number> {
    const bps = (await this.provider.getFeeRateBps(tokenId)) ?? 0;
    const notional = price * size;
    const sign = side === "BUY" ? 1 : 1;
    return (notional * bps * sign) / 10_000;
  }
}
