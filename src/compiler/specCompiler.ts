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
      /** Data Fetch nodes: live JSON/text endpoint. */
      data_url?: string;
      /** Gate nodes: downstream execution only proceeds when true. */
      gate_approved?: boolean;
      /** Loop nodes: bounded iterations (clamped to 1..5 at runtime). */
      max_iterations?: number;
      /** Automatic retries on transient failures (clamped 0..3 at runtime). */
      retries?: number;
      /** Sampling temperature override (clamped 0..2 at runtime). */
      temperature?: number;
      /** Max completion tokens override (clamped 1..32768 at runtime). */
      max_tokens?: number;
      /** Per-agent model override. */
      model?: string;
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

  const nodeIds = new Set<string>();
  for (const n of dag.nodes) {
    if (nodeIds.has(n.id)) {
      errors.push(`Duplicate node id "${n.id}". Node ids must be unique.`);
    }
    nodeIds.add(n.id);
  }

  const edgeIds = new Set<string>();
  const edgePairs = new Set<string>();
  for (const edge of dag.edges) {
    if (edgeIds.has(edge.id)) {
      errors.push(`Duplicate edge id "${edge.id}". Edge ids must be unique.`);
    }
    edgeIds.add(edge.id);
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
      errors.push(`Edge "${edge.id}" references a missing node.`);
    }
    const pair = `${edge.source}->${edge.target}`;
    if (edgePairs.has(pair)) {
      warnings.push(`Duplicate edge from "${edge.source}" to "${edge.target}".`);
    }
    edgePairs.add(pair);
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

  const isSafeUrl = (value: string): boolean => {
    if (value.startsWith("/")) return !value.startsWith("//");
    try {
      const url = new URL(value);
      return url.protocol === "https:" || url.protocol === "http:";
    } catch {
      return false;
    }
  };

  for (const n of dag.nodes) {
    if (!n.data.instructions?.trim()) {
      warnings.push(`Node "${n.data.label}" has empty instructions.`);
    }
    if (n.data.kind === "peer_agentic_site") {
      const url = n.data.peerManifestUrl?.trim();
      if (!url) {
        errors.push(`Peer node "${n.data.label}" is missing a peerManifestUrl.`);
      } else if (!isSafeUrl(url)) {
        errors.push(
          `Peer node "${n.data.label}" has an invalid peerManifestUrl (must be http(s) or a root-relative path).`
        );
      }
    }
    if (n.data.kind === "data_fetch" && !n.data.dataUrl?.trim()) {
      warnings.push(`Data Fetch node "${n.data.label}" has no dataUrl configured.`);
    }
    if (n.data.kind === "gate" && n.data.gateApproved !== true) {
      warnings.push(
        `Approval Gate "${n.data.label}" is not approved yet; runs will stop at this gate until it is approved.`
      );
    }
    if (
      n.data.kind === "loop" &&
      n.data.maxIterations !== undefined &&
      (n.data.maxIterations < 1 || n.data.maxIterations > 5)
    ) {
      warnings.push(`Loop node "${n.data.label}" maxIterations is clamped to 1..5 at runtime.`);
    }
    if (
      n.data.retries !== undefined &&
      (n.data.retries < 0 || n.data.retries > 3 || !Number.isInteger(n.data.retries))
    ) {
      warnings.push(`Node "${n.data.label}" retries is clamped to an integer 0..3 at runtime.`);
    }
    if (n.data.dataUrl?.trim() && !isSafeUrl(n.data.dataUrl.trim())) {
      errors.push(`Node "${n.data.label}" has an invalid dataUrl (must be http(s) or a root-relative path).`);
    }
    if (
      n.data.temperature !== undefined &&
      (!Number.isFinite(n.data.temperature) || n.data.temperature < 0 || n.data.temperature > 2)
    ) {
      warnings.push(`Node "${n.data.label}" temperature is clamped to 0..2 at runtime.`);
    }
    if (
      n.data.maxTokens !== undefined &&
      (!Number.isFinite(n.data.maxTokens) ||
        n.data.maxTokens < 1 ||
        n.data.maxTokens > 32768 ||
        !Number.isInteger(n.data.maxTokens))
    ) {
      warnings.push(`Node "${n.data.label}" maxTokens is clamped to an integer 1..32768 at runtime.`);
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
      ...(node.data.kind === "data_fetch" && node.data.dataUrl?.trim()
        ? { data_url: node.data.dataUrl.trim() }
        : {}),
      ...(node.data.kind === "gate" && typeof node.data.gateApproved === "boolean"
        ? { gate_approved: node.data.gateApproved }
        : {}),
      ...(node.data.kind === "loop" && typeof node.data.maxIterations === "number"
        ? { max_iterations: Math.min(5, Math.max(1, Math.round(node.data.maxIterations))) }
        : {}),
      ...(typeof node.data.retries === "number" && node.data.retries > 0
        ? { retries: Math.min(3, Math.max(0, Math.round(node.data.retries))) }
        : {}),
      ...(typeof node.data.temperature === "number" && Number.isFinite(node.data.temperature)
        ? { temperature: Math.min(2, Math.max(0, node.data.temperature)) }
        : {}),
      ...(typeof node.data.maxTokens === "number" && Number.isFinite(node.data.maxTokens)
        ? { max_tokens: Math.min(32768, Math.max(1, Math.round(node.data.maxTokens))) }
        : {}),
      ...(typeof node.data.modelOverride === "string" && node.data.modelOverride.trim()
        ? { model: node.data.modelOverride.trim().slice(0, 120) }
        : {}),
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
