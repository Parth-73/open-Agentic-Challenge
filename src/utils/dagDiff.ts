import type { AgentDagSpec, AgentNodeKind } from "../types/dag";

export type DagNodeDiffVerdict = "added" | "removed" | "changed" | "unchanged";

export interface DagNodeDiff {
  nodeId: string;
  label: string;
  kind?: AgentNodeKind;
  verdict: DagNodeDiffVerdict;
  changedFields: string[];
}

export interface DagDiffSummary {
  added: number;
  removed: number;
  changed: number;
  unchanged: number;
  edgesAdded: number;
  edgesRemoved: number;
}

export interface DagDiff {
  nodes: DagNodeDiff[];
  summary: DagDiffSummary;
}

const COMPARED_FIELDS = [
  "label",
  "instructions",
  "peerManifestUrl",
  "dataUrl",
  "gateApproved",
  "maxIterations",
  "retries",
  "temperature",
  "maxTokens",
  "modelOverride",
] as const;

function edgeKey(edge: { source: string; target: string }): string {
  return `${edge.source}->${edge.target}`;
}

/**
 * Compares a proposed DAG (e.g. an imported peer network) against the current
 * canvas, reporting node additions/removals, semantic field changes, and
 * edge-count deltas.
 */
export function diffDagSpecs(current: AgentDagSpec, next: AgentDagSpec): DagDiff {
  const currentById = new Map(current.nodes.map((n) => [n.id, n]));
  const nextById = new Map(next.nodes.map((n) => [n.id, n]));
  const orderedIds = [
    ...current.nodes.map((n) => n.id),
    ...next.nodes.map((n) => n.id).filter((id) => !currentById.has(id)),
  ];

  const summary: DagDiffSummary = {
    added: 0,
    removed: 0,
    changed: 0,
    unchanged: 0,
    edgesAdded: 0,
    edgesRemoved: 0,
  };

  const nodes: DagNodeDiff[] = orderedIds.map((nodeId) => {
    const prev = currentById.get(nodeId);
    const candidate = nextById.get(nodeId);
    if (!prev && candidate) {
      summary.added += 1;
      return {
        nodeId,
        label: candidate.data.label,
        kind: candidate.data.kind,
        verdict: "added",
        changedFields: [],
      };
    }
    if (prev && !candidate) {
      summary.removed += 1;
      return {
        nodeId,
        label: prev.data.label,
        kind: prev.data.kind,
        verdict: "removed",
        changedFields: [],
      };
    }
    if (!prev || !candidate) {
      return {
        nodeId,
        label: nodeId,
        verdict: "unchanged",
        changedFields: [],
      };
    }

    const changedFields: string[] = [];
    if (prev.data.kind !== candidate.data.kind) changedFields.push("kind");
    for (const field of COMPARED_FIELDS) {
      if (prev.data[field] !== candidate.data[field]) changedFields.push(field);
    }
    const verdict: DagNodeDiffVerdict = changedFields.length > 0 ? "changed" : "unchanged";
    if (verdict === "changed") summary.changed += 1;
    else summary.unchanged += 1;
    return {
      nodeId,
      label: candidate.data.label,
      kind: candidate.data.kind,
      verdict,
      changedFields,
    };
  });

  const currentEdges = new Set(current.edges.map(edgeKey));
  const nextEdges = new Set(next.edges.map(edgeKey));
  for (const key of nextEdges) {
    if (!currentEdges.has(key)) summary.edgesAdded += 1;
  }
  for (const key of currentEdges) {
    if (!nextEdges.has(key)) summary.edgesRemoved += 1;
  }

  return { nodes, summary };
}
