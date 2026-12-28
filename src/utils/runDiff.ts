import type { NodeRunLog } from "../runtime/browserRunner";

export type RunDiffVerdict =
  | "same"
  | "improved"
  | "regressed"
  | "changed"
  | "added"
  | "removed";

export interface NodeRunDiff {
  nodeId: string;
  label: string;
  baseline?: NodeRunLog;
  current?: NodeRunLog;
  verdict: RunDiffVerdict;
  statusChange?: { from: NodeRunLog["status"]; to: NodeRunLog["status"] };
  durationDeltaMs?: number;
  tokensDelta?: number;
  costDeltaUsd?: number;
  outputChanged: boolean;
}

export interface RunDiffSummary {
  improved: number;
  regressed: number;
  changed: number;
  same: number;
  added: number;
  removed: number;
  durationDeltaMs: number;
  tokensDelta: number;
  costDeltaUsd?: number;
}

export interface RunDiff {
  nodes: NodeRunDiff[];
  summary: RunDiffSummary;
}

export interface RunLike {
  logs: readonly NodeRunLog[];
}

function classify(
  baseline: NodeRunLog | undefined,
  current: NodeRunLog | undefined
): RunDiffVerdict {
  if (!baseline && current) return "added";
  if (baseline && !current) return "removed";
  if (!baseline || !current) return "same";
  if (baseline.status === "failed" && current.status === "success") return "improved";
  if (baseline.status === "success" && current.status === "failed") return "regressed";
  if (baseline.status !== current.status) return "changed";
  if (baseline.output !== current.output) return "changed";
  return "same";
}

/**
 * Compares two runs by node id, surfacing status transitions, output changes,
 * and duration/token/cost deltas (current minus baseline).
 */
export function diffRuns(baseline: RunLike, current: RunLike): RunDiff {
  const baselineById = new Map(baseline.logs.map((log) => [log.nodeId, log]));
  const currentById = new Map(current.logs.map((log) => [log.nodeId, log]));
  const orderedIds = [
    ...baseline.logs.map((log) => log.nodeId),
    ...current.logs.map((log) => log.nodeId).filter((id) => !baselineById.has(id)),
  ];

  const summary: RunDiffSummary = {
    improved: 0,
    regressed: 0,
    changed: 0,
    same: 0,
    added: 0,
    removed: 0,
    durationDeltaMs: 0,
    tokensDelta: 0,
  };
  let hasCost = false;
  let costDelta = 0;

  const nodes: NodeRunDiff[] = orderedIds.map((nodeId) => {
    const base = baselineById.get(nodeId);
    const cur = currentById.get(nodeId);
    const verdict = classify(base, cur);
    summary[verdict] += 1;

    const durationDeltaMs = (cur?.durationMs ?? 0) - (base?.durationMs ?? 0);
    summary.durationDeltaMs += durationDeltaMs;
    const tokensDelta = (cur?.tokens ?? 0) - (base?.tokens ?? 0);
    summary.tokensDelta += tokensDelta;

    let costDeltaUsd: number | undefined;
    if (cur?.costUsd !== undefined || base?.costUsd !== undefined) {
      costDeltaUsd = (cur?.costUsd ?? 0) - (base?.costUsd ?? 0);
      hasCost = true;
      costDelta += costDeltaUsd;
    }

    return {
      nodeId,
      label: cur?.label ?? base?.label ?? nodeId,
      ...(base ? { baseline: base } : {}),
      ...(cur ? { current: cur } : {}),
      verdict,
      ...(base && cur && base.status !== cur.status
        ? { statusChange: { from: base.status, to: cur.status } }
        : {}),
      ...(base || cur ? { durationDeltaMs } : {}),
      ...(base?.tokens !== undefined || cur?.tokens !== undefined ? { tokensDelta } : {}),
      ...(costDeltaUsd !== undefined ? { costDeltaUsd } : {}),
      outputChanged: Boolean(base && cur && base.output !== cur.output),
    };
  });

  if (hasCost) summary.costDeltaUsd = costDelta;
  return { nodes, summary };
}
