import type { AgentDagSpec } from "../types/dag";

export interface CompiledNetworkManifest {
  spec_version: string;
  site_name: string;
  networks: Array<{
    id: string;
    name: string;
    description: string;
    network_file: string;
    front_agent: string;
  }>;
  runtime: string;
  byok_supported: boolean;
}

export interface CompiledNetworkJson {
  id: string;
  name: string;
  description: string;
  front_agent: string;
  agents: Record<
    string,
    {
      instructions: string;
      kind: string;
      tools: string[];
      downstream: string[];
      peer_manifest_url?: string;
    }
  >;
}

export interface SpecValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * Validates that a DAG spec conforms to Open Agentic Web MVP requirements
 * (non-empty nodes, valid front_agent, acyclic graph, peer URLs present).
 */
export function validateDagSpec(dag: AgentDagSpec): SpecValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (dag.nodes.length === 0) {
    errors.push("DAG must contain at least one node.");
    return { valid: false, errors, warnings };
  }

  const nodeIds = new Set(dag.nodes.map((n) => n.id));
  for (const edge of dag.edges) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
      errors.push(`Edge "${edge.id}" references a missing node.`);
    }
  }

  // Cycle detection via DFS
  const adj = new Map<string, string[]>();
  for (const n of dag.nodes) adj.set(n.id, []);
  for (const e of dag.edges) {
    if (adj.has(e.source)) adj.get(e.source)!.push(e.target);
  }
  const state = new Map<string, "visiting" | "done">();
  const hasCycle = (id: string): boolean => {
    state.set(id, "visiting");
    for (const next of adj.get(id) ?? []) {
      if (state.get(next) === "visiting") return true;
      if (!state.has(next) && hasCycle(next)) return true;
    }
    state.set(id, "done");
    return false;
  };
  for (const n of dag.nodes) {
    if (!state.has(n.id) && hasCycle(n.id)) {
      errors.push("DAG contains a cycle; Open Agentic Web workflows must be acyclic.");
      break;
    }
  }

  for (const n of dag.nodes) {
    if (!n.data.instructions?.trim()) {
      warnings.push(`Node "${n.data.label}" has empty instructions.`);
    }
    if (n.data.kind === "peer_agentic_site" && !n.data.peerManifestUrl?.trim()) {
      errors.push(`Peer node "${n.data.label}" is missing a peerManifestUrl.`);
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

/**
 * Compiles a visual DAG specification into Open Agentic Web MVP artifacts
 * (`agent-manifest.json` + `<id>.network.json`).
 */
export function compileDagToAgenticSpec(dag: AgentDagSpec): {
  manifest: CompiledNetworkManifest;
  network: CompiledNetworkJson;
} {
  const downstreamById = new Map<string, string[]>();
  for (const edge of dag.edges) {
    const list = downstreamById.get(edge.source) ?? [];
    list.push(edge.target);
    downstreamById.set(edge.source, list);
  }

  const agents: CompiledNetworkJson["agents"] = {};
  for (const node of dag.nodes) {
    agents[node.id] = {
      instructions: node.data.instructions ?? node.data.label,
      kind: node.data.kind,
      tools: downstreamById.get(node.id) ?? [],
      downstream: downstreamById.get(node.id) ?? [],
      ...(node.data.peerManifestUrl ? { peer_manifest_url: node.data.peerManifestUrl } : {}),
    };
  }

  const frontAgent = dag.nodes[0]?.id ?? "entry";

  return {
    manifest: {
      spec_version: "0.3-mvp",
      site_name: dag.name,
      networks: [
        {
          id: dag.id,
          name: dag.name,
          description: dag.description,
          network_file: `/networks/${dag.id}.network.json`,
          front_agent: frontAgent,
        },
      ],
      runtime: "/runtime/browser-runtime.js",
      byok_supported: true,
    },
    network: {
      id: dag.id,
      name: dag.name,
      description: dag.description,
      front_agent: frontAgent,
      agents,
    },
  };
}
