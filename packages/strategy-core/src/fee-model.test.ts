import { describe, expect, it } from "vitest";
import { ApiFeeModel, ZeroFeeModel } from "./fee-model.js";

describe("fee model", () => {
  it("zero fee model always returns zero", async () => {
    const feeModel = new ZeroFeeModel();
    await expect(feeModel.estimateFee("token", "BUY", 0.5, 10)).resolves.toBe(0);
  });

  it("api fee model uses bps from provider", async () => {
    const feeModel = new ApiFeeModel({
      getFeeRateBps: async () => 25,
    });

    const fee = await feeModel.estimateFee("token", "BUY", 0.4, 50);
    expect(fee).toBeCloseTo(0.05, 6);
  });
});
