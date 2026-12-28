import { describe, expect, it } from "vitest";
import { buildRunReport, formatRunReportMarkdown } from "../runReport";
import { DAG_TEMPLATES } from "../../data/templates";
import type { NodeRunLog } from "../../runtime/browserRunner";

const LOGS: NodeRunLog[] = [
  {
    nodeId: "start",
    label: "Start",
    status: "success",
    durationMs: 120,
    output: "started\n```inline```",
    attempts: 2,
    tokens: 1500,
    promptTokens: 1000,
    completionTokens: 500,
    costUsd: 0.00045,
  },
  {
    nodeId: "finish",
    label: "Finish",
    status: "failed",
    durationMs: 30,
    output: "",
    attempts: 1,
  },
];

describe("runReport", () => {
  it("aggregates summary metrics, node kinds, attempts, tokens, and cost", () => {
    const dag = DAG_TEMPLATES[0];
    const report = buildRunReport({
      dagId: dag.id,
      dagName: dag.name,
      nodes: dag.nodes,
      logs: LOGS,
      model: "gpt-4o-mini",
      runInput: "Analyze NVDA",
      timestamp: new Date("2026-01-02T03:04:05.000Z"),
    });
    expect(report.version).toBe(1);
    expect(report.summary).toMatchObject({
      dagId: dag.id,
      dagName: dag.name,
      timestamp: "2026-01-02T03:04:05.000Z",
      model: "gpt-4o-mini",
      runInput: "Analyze NVDA",
      totalNodes: 2,
      succeeded: 1,
      failed: 1,
      totalDurationMs: 150,
      totalTokens: 1500,
      promptTokens: 1000,
      completionTokens: 500,
    });
    expect(report.summary.estimatedCostUsd).toBeCloseTo(0.00045, 10);
    const start = report.nodes[0];
    expect(start.kind).toBe(dag.nodes.find((n) => n.id === "start")?.data.kind);
    expect(start.attempts).toBe(2);
    expect(report.nodes[1].costUsd).toBeUndefined();
    expect(report.nodes[1].kind).toBe(dag.nodes.find((n) => n.id === "finish")?.data.kind);
  });

  it("estimates missing node costs from model pricing and token counts", () => {
    const report = buildRunReport({
      dagId: "x",
      nodes: [],
      logs: [
        {
          nodeId: "a",
          label: "A",
          status: "success",
          durationMs: 5,
          output: "ok",
          tokens: 1000,
        },
      ],
      model: "gpt-4o-mini",
    });
    expect(report.nodes[0].costUsd).toBeCloseTo(0.00015, 12);
    expect(report.summary.estimatedCostUsd).toBeCloseTo(0.00015, 12);
  });

  it("formats markdown with summary table, node details, and safe code fences", () => {
    const report = buildRunReport({
      dagId: "dag_1",
      dagName: "My DAG",
      nodes: DAG_TEMPLATES[0].nodes,
      logs: LOGS,
      model: "gpt-4o-mini",
      runInput: "line one\nline two",
      timestamp: new Date("2026-01-02T03:04:05.000Z"),
    });
    const md = formatRunReportMarkdown(report);
    expect(md).toContain("# Run Report: My DAG");
    expect(md).toContain("| Nodes | 2 |");
    expect(md).toContain("| Succeeded | 1 |");
    expect(md).toContain("| Failed | 1 |");
    expect(md).toContain("| Total duration | 150ms |");
    expect(md).toContain("| Total tokens | 1500 |");
    expect(md).toContain("| Prompt / completion tokens | 1000 / 500 |");
    expect(md).toContain("| Estimated cost | $0.000450 |");
    expect(md).toContain("- **Run input:** line one line two");
    expect(md).toContain("### 1. Start (`start`) — success");
    expect(md).toContain("- **Attempts:** 2");
    expect(md).toContain("- **Tokens:** 1500 (prompt 1000 / completion 500)");
    expect(md).toContain("- **Estimated cost:** $0.000450");
    // Triple backticks inside output are defused so they cannot break the fence.
    expect(md).toContain("`\u200b``inline`\u200b``");
    expect(md).toContain("(no output)");
  });

  it("handles empty logs gracefully", () => {
    const report = buildRunReport({ dagId: "empty", nodes: [], logs: [] });
    expect(report.summary.totalNodes).toBe(0);
    expect(report.summary.estimatedCostUsd).toBeUndefined();
    const md = formatRunReportMarkdown(report);
    expect(md).toContain("_No node logs were captured for this run._");
    expect(md).not.toContain("Estimated cost");
  });
});
