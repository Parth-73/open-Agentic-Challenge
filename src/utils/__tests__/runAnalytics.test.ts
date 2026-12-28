import { describe, expect, it } from "vitest";
import { computeRunAnalytics } from "../runAnalytics";
import type { NodeRunLog } from "../../runtime/browserRunner";

function log(partial: Partial<NodeRunLog> & { nodeId: string }): NodeRunLog {
  return {
    label: partial.nodeId,
    status: "success",
    durationMs: 100,
    output: "ok",
    ...partial,
  };
}

describe("computeRunAnalytics", () => {
  it("returns zeroed analytics for no runs", () => {
    const empty = computeRunAnalytics([]);
    expect(empty).toEqual({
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
    });
    expect(empty.totalCostUsd).toBeUndefined();
    expect(empty.mostFailedNode).toBeUndefined();
    expect(empty.slowestNode).toBeUndefined();
  });

  it("aggregates success rates, durations, tokens, cost, retries, and hotspots", () => {
    const runs = [
      {
        totalMs: 100,
        logs: [
          log({ nodeId: "a", label: "A", durationMs: 80, tokens: 100, costUsd: 0.001, attempts: 2 }),
          log({ nodeId: "b", label: "B", durationMs: 20, tokens: 50, costUsd: 0.0005 }),
        ],
      },
      {
        totalMs: 300,
        logs: [
          log({ nodeId: "a", label: "A", durationMs: 60, status: "failed", output: "boom" }),
          log({ nodeId: "b", label: "B", durationMs: 40, tokens: 50 }),
        ],
      },
      {
        totalMs: 200,
        logs: [
          log({ nodeId: "a", label: "A", durationMs: 60, status: "failed", output: "boom" }),
          log({ nodeId: "b", label: "B", durationMs: 40, attempts: 3 }),
        ],
      },
    ];
    const analytics = computeRunAnalytics(runs);
    expect(analytics.runCount).toBe(3);
    // Only the first run had all-success logs.
    expect(analytics.runSuccessRate).toBeCloseTo(1 / 3, 10);
    // 4 successes out of 6 node executions.
    expect(analytics.nodeSuccessRate).toBeCloseTo(4 / 6, 10);
    expect(analytics.totalNodeExecutions).toBe(6);
    expect(analytics.totalFailedExecutions).toBe(2);
    expect(analytics.avgDurationMs).toBe(200);
    expect(analytics.totalTokens).toBe(200);
    expect(analytics.avgTokensPerRun).toBe(67);
    expect(analytics.totalCostUsd).toBeCloseTo(0.0015, 12);
    expect(analytics.avgCostUsd).toBeCloseTo(0.0005, 12);
    // attempts: 2,1,1,1,1,3 => 9 / 6 = 1.5
    expect(analytics.avgAttempts).toBe(1.5);
    expect(analytics.retriedExecutions).toBe(2);
    expect(analytics.mostFailedNode).toMatchObject({
      nodeId: "a",
      label: "A",
      failures: 2,
      avgDurationMs: 67,
    });
    expect(analytics.slowestNode).toMatchObject({
      nodeId: "a",
      label: "A",
      avgDurationMs: 67,
    });
  });

  it("omits cost fields when no log has cost data", () => {
    const analytics = computeRunAnalytics([
      { totalMs: 50, logs: [log({ nodeId: "a", tokens: 10 })] },
    ]);
    expect(analytics.totalCostUsd).toBeUndefined();
    expect(analytics.avgCostUsd).toBeUndefined();
    expect(analytics.slowestNode?.avgDurationMs).toBe(100);
  });
});
