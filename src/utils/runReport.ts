import type { AgentDagNode } from "../types/dag";
import type { NodeRunLog } from "../runtime/browserRunner";
import { estimateUsageCost, formatUsd } from "../runtime/pricing";

export interface RunReportNode {
  nodeId: string;
  label: string;
  kind?: string;
  status: NodeRunLog["status"];
  attempts: number;
  durationMs: number;
  output: string;
  tokens?: number;
  promptTokens?: number;
  completionTokens?: number;
  costUsd?: number;
}

export interface RunReportSummary {
  dagId: string;
  dagName: string;
  timestamp: string;
  model?: string;
  runInput: string;
  totalNodes: number;
  succeeded: number;
  failed: number;
  totalDurationMs: number;
  totalTokens: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd?: number;
}

export interface RunReport {
  version: 1;
  summary: RunReportSummary;
  nodes: RunReportNode[];
}

export interface BuildRunReportInput {
  dagId: string;
  dagName?: string;
  nodes: readonly AgentDagNode[];
  logs: readonly NodeRunLog[];
  model?: string;
  runInput?: string;
  timestamp?: Date;
}

export function buildRunReport(input: BuildRunReportInput): RunReport {
  const kindById = new Map(input.nodes.map((n) => [n.id, n.data.kind]));
  let succeeded = 0;
  let failed = 0;
  let totalDurationMs = 0;
  let totalTokens = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let totalCost = 0;
  let hasCost = false;

  const reportNodes: RunReportNode[] = input.logs.map((log) => {
    if (log.status === "success") succeeded += 1;
    else if (log.status === "failed") failed += 1;
    totalDurationMs += log.durationMs;
    totalTokens += log.tokens ?? 0;
    promptTokens += log.promptTokens ?? 0;
    completionTokens += log.completionTokens ?? 0;

    let costUsd = log.costUsd;
    if (costUsd === undefined && log.tokens !== undefined) {
      costUsd = estimateUsageCost(input.model, {
        promptTokens: log.promptTokens,
        completionTokens: log.completionTokens,
        totalTokens: log.tokens,
      });
    }
    if (costUsd !== undefined) {
      hasCost = true;
      totalCost += costUsd;
    }

    const kind = kindById.get(log.nodeId);
    return {
      nodeId: log.nodeId,
      label: log.label,
      ...(kind ? { kind } : {}),
      status: log.status,
      attempts: log.attempts ?? 1,
      durationMs: log.durationMs,
      output: log.output,
      ...(log.tokens !== undefined ? { tokens: log.tokens } : {}),
      ...(log.promptTokens !== undefined ? { promptTokens: log.promptTokens } : {}),
      ...(log.completionTokens !== undefined ? { completionTokens: log.completionTokens } : {}),
      ...(costUsd !== undefined ? { costUsd } : {}),
    };
  });

  return {
    version: 1,
    summary: {
      dagId: input.dagId,
      dagName: input.dagName?.trim() || input.dagId,
      timestamp: (input.timestamp ?? new Date()).toISOString(),
      ...(input.model ? { model: input.model } : {}),
      runInput: input.runInput ?? "",
      totalNodes: reportNodes.length,
      succeeded,
      failed,
      totalDurationMs,
      totalTokens,
      promptTokens,
      completionTokens,
      ...(hasCost ? { estimatedCostUsd: totalCost } : {}),
    },
    nodes: reportNodes,
  };
}

function codeBlock(text: string): string {
  const safe = text.replace(/```/g, "`\u200b``");
  return ["```", safe, "```"].join("\n");
}

export function formatRunReportMarkdown(report: RunReport): string {
  const { summary } = report;
  const lines: string[] = [
    `# Run Report: ${summary.dagName}`,
    "",
    `- **DAG ID:** \`${summary.dagId}\``,
    `- **Timestamp:** ${summary.timestamp}`,
  ];
  if (summary.model) lines.push(`- **Model:** \`${summary.model}\``);
  lines.push(
    `- **Run input:** ${summary.runInput.replace(/\s+/g, " ").trim() || "(empty)"}`,
    "",
    "## Summary",
    "",
    "| Metric | Value |",
    "| --- | --- |",
    `| Nodes | ${summary.totalNodes} |`,
    `| Succeeded | ${summary.succeeded} |`,
    `| Failed | ${summary.failed} |`,
    `| Total duration | ${summary.totalDurationMs}ms |`,
    `| Total tokens | ${summary.totalTokens} |`,
    `| Prompt / completion tokens | ${summary.promptTokens} / ${summary.completionTokens} |`
  );
  if (summary.estimatedCostUsd !== undefined) {
    lines.push(`| Estimated cost | ${formatUsd(summary.estimatedCostUsd)} |`);
  }
  lines.push("", "## Nodes", "");

  if (report.nodes.length === 0) {
    lines.push("_No node logs were captured for this run._", "");
    return lines.join("\n");
  }

  report.nodes.forEach((node, index) => {
    lines.push(
      `### ${index + 1}. ${node.label} (\`${node.nodeId}\`) — ${node.status}`,
      ""
    );
    lines.push(`- **Kind:** ${node.kind ?? "unknown"}`);
    lines.push(`- **Attempts:** ${node.attempts}`);
    lines.push(`- **Duration:** ${node.durationMs}ms`);
    if (node.tokens !== undefined) {
      const breakdown =
        node.promptTokens !== undefined || node.completionTokens !== undefined
          ? ` (prompt ${node.promptTokens ?? 0} / completion ${node.completionTokens ?? 0})`
          : "";
      lines.push(`- **Tokens:** ${node.tokens}${breakdown}`);
    }
    if (node.costUsd !== undefined) {
      lines.push(`- **Estimated cost:** ${formatUsd(node.costUsd)}`);
    }
    lines.push("", codeBlock(node.output || "(no output)"), "");
  });

  return lines.join("\n");
}
