import { describe, expect, it } from "vitest";
import { estimateUsageCost, findModelPrice, formatUsd } from "../pricing";

describe("pricing", () => {
  it("matches the most specific model pattern first", () => {
    expect(findModelPrice("gpt-4o-mini")).toEqual({
      inputPerMillion: 0.15,
      outputPerMillion: 0.6,
    });
    expect(findModelPrice("openai/gpt-4o")).toEqual({
      inputPerMillion: 2.5,
      outputPerMillion: 10,
    });
    expect(findModelPrice("gpt-4o-2024-08-06")?.inputPerMillion).toBe(2.5);
    expect(findModelPrice("meta-llama/llama-3.1-8b-instruct:free")).toEqual({
      inputPerMillion: 0,
      outputPerMillion: 0,
    });
    expect(findModelPrice("some-provider/model:free")?.inputPerMillion).toBe(0);
    expect(findModelPrice("unknown-model")).toBeUndefined();
    expect(findModelPrice("")).toBeUndefined();
    expect(findModelPrice(null)).toBeUndefined();
  });

  it("estimates split prompt/completion costs", () => {
    // 10 prompt @ $0.15/M + 5 completion @ $0.60/M = 1.5e-6 + 3e-6 = 4.5e-6
    expect(
      estimateUsageCost("gpt-4o-mini", {
        promptTokens: 10,
        completionTokens: 5,
        totalTokens: 15,
      })
    ).toBeCloseTo(0.0000045, 12);
  });

  it("prices combined totals at the input rate when split counts are missing", () => {
    expect(estimateUsageCost("gpt-4o-mini", { totalTokens: 1_000_000 })).toBeCloseTo(0.15, 12);
    expect(estimateUsageCost("gpt-4o-mini", {})).toBeUndefined();
    expect(estimateUsageCost("unknown-model", { totalTokens: 100 })).toBeUndefined();
    expect(estimateUsageCost("gpt-4o-mini", null)).toBeUndefined();
    expect(estimateUsageCost("demo-local", { promptTokens: 1 })).toBeUndefined();
  });

  it("returns zero for explicitly free models and formats small amounts", () => {
    expect(
      estimateUsageCost("meta-llama/llama-3.1-8b-instruct:free", {
        promptTokens: 1000,
        completionTokens: 1000,
      })
    ).toBe(0);
    expect(formatUsd(0)).toBe("$0.00");
    expect(formatUsd(Number.NaN)).toBe("$0.00");
    expect(formatUsd(0.00000285)).toBe("$0.00000285");
    expect(formatUsd(0.0045)).toBe("$0.004500");
    expect(formatUsd(0.42)).toBe("$0.4200");
    expect(formatUsd(12.345)).toBe("$12.35");
  });
});
