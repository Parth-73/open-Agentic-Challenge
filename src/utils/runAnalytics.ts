import type { NodeRunLog } from "../runtime/browserRunner";

export interface RunAnalyticsInput {
  totalMs: number;
  logs: readonly NodeRunLog[];
}

export interface NodeAggregate {
  nodeId: string;
  label: string;
  failures: number;
  avgDurationMs: number;
  executions: number;
}

export interface RunAnalytics {
  runCount: number;
  /** Fraction of runs (with at least one log) where every node succeeded. */
  runSuccessRate: number;
  /** Fraction of node executions that succeeded across all runs. */
  nodeSuccessRate: number;
  totalNodeExecutions: number;
  totalFailedExecutions: number;
  avgDurationMs: number;
  totalTokens: number;
  avgTokensPerRun: number;
  totalCostUsd?: number;
  avgCostUsd?: number;
  avgAttempts: number;
  retriedExecutions: number;
  mostFailedNode?: NodeAggregate;
  slowestNode?: NodeAggregate;
}

/**
 * Aggregates success rates, durations, tokens, estimated cost, retries, and
 * per-node hotspots across a collection of runs.
 */
export function computeRunAnalytics(records: readonly RunAnalyticsInput[]): RunAnalytics {
  const runCount = records.length;
  if (runCount === 0) {
    return {
      runCount: 0,
      runSuccessRate: 0,
      nodeSuccessRate: 0,
      totalNodeExecutions: 0,
      totalFailedExecutions: 0,
      avgDurationMs: 0,
      totalTokens: 0,
      avgTokensPerRun: 0,
      avgAttempts: 0,
      retriedExecutions: 0,
    };
  }

  let cleanRuns = 0;
  let totalDurationMs = 0;
  let totalTokens = 0;
  let totalNodeExecutions = 0;
  let totalSucceededExecutions = 0;
  let totalFailedExecutions = 0;
  let totalAttempts = 0;
  let retriedExecutions = 0;
  let totalCostUsd = 0;
  let hasCost = false;

  const byNode = new Map<
    string,
    { label: string; executions: number; failures: number; totalDurationMs: number }
  >();

  for (const record of records) {
    totalDurationMs += record.totalMs;
    if (
      record.logs.length > 0 &&
      record.logs.every((log) => log.status === "success")
    ) {
      cleanRuns += 1;
    }

    for (const log of record.logs) {
      totalNodeExecutions += 1;
      if (log.status === "success") totalSucceededExecutions += 1;
      if (log.status === "failed") totalFailedExecutions += 1;
      totalTokens += log.tokens ?? 0;
      const attempts = log.attempts ?? 1;
      totalAttempts += attempts;
      if (attempts > 1) retriedExecutions += 1;
      if (log.costUsd !== undefined) {
        hasCost = true;
        totalCostUsd += log.costUsd;
      }

      const existing = byNode.get(log.nodeId) ?? {
        label: log.label,
        executions: 0,
        failures: 0,
        totalDurationMs: 0,
      };
      existing.label = log.label;
      existing.executions += 1;
      if (log.status === "failed") existing.failures += 1;
      existing.totalDurationMs += log.durationMs;
      byNode.set(log.nodeId, existing);
    }
  }

  let mostFailedNode: NodeAggregate | undefined;
  let slowestNode: NodeAggregate | undefined;
  for (const [nodeId, agg] of byNode) {
    const summary: NodeAggregate = {
      nodeId,
      label: agg.label,
      failures: agg.failures,
      avgDurationMs: Math.round(agg.totalDurationMs / agg.executions),
      executions: agg.executions,
    };
    if (
      summary.failures > 0 &&
      (!mostFailedNode || summary.failures > mostFailedNode.failures)
    ) {
      mostFailedNode = summary;
    }
    if (!slowestNode || summary.avgDurationMs > slowestNode.avgDurationMs) {
      slowestNode = summary;
    }
  }

  return {
    runCount,
    runSuccessRate: cleanRuns / runCount,
    nodeSuccessRate:
      totalNodeExecutions > 0 ? totalSucceededExecutions / totalNodeExecutions : 0,
    totalNodeExecutions,
    totalFailedExecutions,
    avgDurationMs: Math.round(totalDurationMs / runCount),
    totalTokens,
    avgTokensPerRun: Math.round(totalTokens / runCount),
    ...(hasCost
      ? { totalCostUsd, avgCostUsd: totalCostUsd / runCount }
      : {}),
    avgAttempts: totalNodeExecutions > 0 ? totalAttempts / totalNodeExecutions : 0,
    retriedExecutions,
    ...(mostFailedNode ? { mostFailedNode } : {}),
    ...(slowestNode ? { slowestNode } : {}),
  };
}
