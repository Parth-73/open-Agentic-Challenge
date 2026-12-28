import type { AgentDagEdge, AgentDagNode, AgentDagSpec, AgentNodeKind } from "../types/dag";
import { NODE_KINDS } from "../compiler/parseDag";
import { layoutDagNodes } from "./layoutDag";

export interface NetworkDagInput {
  id: string;
  name?: string;
  description?: string;
  front_agent?: string;
  agents: Record<
    string,
    {
      instructions?: string;
      kind?: string;
      downstream?: string[];
      peer_manifest_url?: string;
      data_url?: string;
      gate_approved?: boolean;
      max_iterations?: number;
      retries?: number;
      temperature?: number;
      max_tokens?: number;
      model?: string;
    }
  >;
}

function toNodeKind(kind: unknown): AgentNodeKind {
  return typeof kind === "string" && (NODE_KINDS as readonly string[]).includes(kind)
    ? (kind as AgentNodeKind)
    : "causal_agent";
}

/**
 * Converts a normalized network definition into a visual DAG spec, filtering
 * dangling/duplicate edges and coercing unknown node kinds.
 */
export function networkToDagSpec(network: NetworkDagInput): AgentDagSpec {
  const entries = Object.entries(network.agents ?? {});
  const nodes: AgentDagNode[] = entries.map(([id, agent]) => {
    const kind = toNodeKind(agent.kind);
    const instructions =
      typeof agent.instructions === "string" && agent.instructions.trim()
        ? agent.instructions
        : id;
    return {
      id,
      type: kind,
      position: { x: 0, y: 0 },
      data: {
        label: id.replace(/_/g, " "),
        kind,
        instructions,
        ...(agent.peer_manifest_url ? { peerManifestUrl: agent.peer_manifest_url } : {}),
        ...(agent.data_url ? { dataUrl: agent.data_url } : {}),
        ...(typeof agent.gate_approved === "boolean" ? { gateApproved: agent.gate_approved } : {}),
        ...(typeof agent.max_iterations === "number" ? { maxIterations: agent.max_iterations } : {}),
        ...(typeof agent.retries === "number" ? { retries: agent.retries } : {}),
        ...(typeof agent.temperature === "number" ? { temperature: agent.temperature } : {}),
        ...(typeof agent.max_tokens === "number" ? { maxTokens: agent.max_tokens } : {}),
        ...(typeof agent.model === "string" && agent.model.trim()
          ? { modelOverride: agent.model.trim() }
          : {}),
        status: "idle",
      },
    };
  });

  const validIds = new Set(nodes.map((n) => n.id));
  const edgeKeys = new Set<string>();
  const edges: AgentDagEdge[] = [];
  for (const [source, agent] of entries) {
    for (const target of agent.downstream ?? []) {
      if (target === source || !validIds.has(target)) continue;
      const key = `${source}->${target}`;
      if (edgeKeys.has(key)) continue;
      edgeKeys.add(key);
      edges.push({
        id: `imp_${source}_${target}`,
        source,
        target,
      });
    }
  }

  const title = network.name?.trim() || network.id || "Imported Network";
  const description =
    network.description?.trim() || "Imported from Open Agentic Web network JSON";

  return {
    id: network.id?.trim() || `imported_${Date.now()}`,
    name: title,
    description,
    nodes: layoutDagNodes(nodes, edges, "LR"),
    edges,
  };
}
