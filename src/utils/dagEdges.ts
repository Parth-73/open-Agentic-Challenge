import type { AgentDagEdge } from "../types/dag";

export interface EdgeConnectionCandidate {
  source?: string | null;
  target?: string | null;
}

/**
 * Returns true when a new canvas connection is structurally valid:
 * non-empty endpoints, no self-loops, and no duplicate source->target edge.
 */
export function canConnectDag(
  edges: readonly Pick<AgentDagEdge, "source" | "target">[],
  connection: EdgeConnectionCandidate
): boolean {
  const { source, target } = connection;
  if (!source || !target) return false;
  if (source === target) return false;
  return !edges.some((edge) => edge.source === source && edge.target === target);
}
