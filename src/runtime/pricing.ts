export interface TokenUsageLike {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface ModelPrice {
  /** USD per 1,000,000 input/prompt tokens. */
  inputPerMillion: number;
  /** USD per 1,000,000 output/completion tokens. */
  outputPerMillion: number;
}

export interface PricingRule {
  /** Substring matched against the lowercased model identifier. */
  pattern: string;
  price: ModelPrice;
}

/**
 * Small, conservative list-price table for common models. Unknown models
 * return no estimate rather than a misleading number.
 */
export const PRICING_RULES: readonly PricingRule[] = [
  { pattern: "gpt-4o-mini", price: { inputPerMillion: 0.15, outputPerMillion: 0.6 } },
  { pattern: "gpt-4o", price: { inputPerMillion: 2.5, outputPerMillion: 10 } },
  { pattern: "gpt-4.1-mini", price: { inputPerMillion: 0.4, outputPerMillion: 1.6 } },
  { pattern: "gpt-4.1-nano", price: { inputPerMillion: 0.1, outputPerMillion: 0.4 } },
  { pattern: "gpt-4.1", price: { inputPerMillion: 2, outputPerMillion: 8 } },
  { pattern: "o4-mini", price: { inputPerMillion: 1.1, outputPerMillion: 4.4 } },
  { pattern: "o3-mini", price: { inputPerMillion: 1.1, outputPerMillion: 4.4 } },
  { pattern: "llama-3.1-8b-instruct:free", price: { inputPerMillion: 0, outputPerMillion: 0 } },
  { pattern: "llama-3.1-70b-instruct", price: { inputPerMillion: 0.6, outputPerMillion: 0.6 } },
  { pattern: "llama3.2", price: { inputPerMillion: 0, outputPerMillion: 0 } },
  { pattern: "local-simulator", price: { inputPerMillion: 0, outputPerMillion: 0 } },
];

export function findModelPrice(model: string | undefined | null): ModelPrice | undefined {
  if (!model) return undefined;
  const normalized = model.trim().toLowerCase();
  if (!normalized) return undefined;
  if (normalized.endsWith(":free")) return { inputPerMillion: 0, outputPerMillion: 0 };
  // Longest patterns first so "gpt-4o-mini" wins over "gpt-4o".
  const rules = [...PRICING_RULES].sort((a, b) => b.pattern.length - a.pattern.length);
  for (const rule of rules) {
    if (normalized.includes(rule.pattern)) return rule.price;
  }
  return undefined;
}

/**
 * Estimates USD cost for a single response using prompt/completion token
 * counts. Falls back to pricing all tokens at the input rate when the provider
 * only reported a combined total.
 */
export function estimateUsageCost(
  model: string | undefined | null,
  usage: TokenUsageLike | undefined | null
): number | undefined {
  const price = findModelPrice(model);
  if (!price || !usage) return undefined;
  const hasSplit =
    usage.promptTokens !== undefined || usage.completionTokens !== undefined;
  if (hasSplit) {
    const prompt = usage.promptTokens ?? 0;
    const completion = usage.completionTokens ?? 0;
    return (
      (prompt / 1_000_000) * price.inputPerMillion +
      (completion / 1_000_000) * price.outputPerMillion
    );
  }
  if (usage.totalTokens === undefined) return undefined;
  return (usage.totalTokens / 1_000_000) * price.inputPerMillion;
}

export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return "$0.00";
  if (amount < 0.0001) return `$${amount.toFixed(8)}`;
  if (amount < 0.01) return `$${amount.toFixed(6)}`;
  if (amount < 1) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(2)}`;
}
