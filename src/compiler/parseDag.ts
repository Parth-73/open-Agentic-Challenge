import type {
  AgentDagEdge,
  AgentDagNode,
  AgentDagSpec,
  AgentNodeKind,
  NodeRunStatus,
} from "../types/dag";
import type { CompiledNetworkJson } from "./specCompiler";

export const NODE_KINDS: readonly AgentNodeKind[] = [
  "trigger",
  "data_fetch",
  "peer_agentic_site",
  "causal_agent",
  "loop",
  "gate",
  "output",
];

const RUN_STATUSES: readonly NodeRunStatus[] = [
  "idle",
  "queued",
  "running",
  "success",
  "failed",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function isNodeKind(value: unknown): value is AgentNodeKind {
  return typeof value === "string" && (NODE_KINDS as readonly string[]).includes(value);
}

function isRunStatus(value: unknown): value is NodeRunStatus {
  return typeof value === "string" && (RUN_STATUSES as readonly string[]).includes(value);
}

function sanitizeNode(raw: unknown): AgentDagNode | null {
  if (!isRecord(raw)) return null;
  const id = asString(raw.id).trim();
  if (!id || !isRecord(raw.data)) return null;

  const data = raw.data;
  const kind: AgentNodeKind = isNodeKind(data.kind)
    ? data.kind
    : isNodeKind(raw.type)
      ? (raw.type as AgentNodeKind)
      : "causal_agent";
  const label = asString(data.label).trim() || id;
  const rawPos = isRecord(raw.position) ? raw.position : {};
  const position = {
    x: typeof rawPos.x === "number" && Number.isFinite(rawPos.x) ? rawPos.x : 0,
    y: typeof rawPos.y === "number" && Number.isFinite(rawPos.y) ? rawPos.y : 0,
  };

  return {
    id,
    type: kind,
    position,
    data: {
      label,
      kind,
      status: isRunStatus(data.status) ? data.status : "idle",
      instructions: typeof data.instructions === "string" ? data.instructions : undefined,
      peerManifestUrl:
        typeof data.peerManifestUrl === "string" ? data.peerManifestUrl : undefined,
      dataUrl: typeof data.dataUrl === "string" ? data.dataUrl : undefined,
      gateApproved: typeof data.gateApproved === "boolean" ? data.gateApproved : undefined,
      maxIterations:
        typeof data.maxIterations === "number" && Number.isFinite(data.maxIterations)
          ? Math.min(5, Math.max(1, Math.round(data.maxIterations)))
          : undefined,
      retries:
        typeof data.retries === "number" && Number.isFinite(data.retries)
          ? Math.min(3, Math.max(0, Math.round(data.retries)))
          : undefined,
      temperature:
        typeof data.temperature === "number" && Number.isFinite(data.temperature)
          ? Math.min(2, Math.max(0, data.temperature))
          : undefined,
      maxTokens:
        typeof data.maxTokens === "number" && Number.isFinite(data.maxTokens)
          ? Math.min(32768, Math.max(1, Math.round(data.maxTokens)))
          : undefined,
      modelOverride:
        typeof data.modelOverride === "string" && data.modelOverride.trim()
          ? data.modelOverride.trim().slice(0, 120)
          : undefined,
      lastOutput: typeof data.lastOutput === "string" ? data.lastOutput : undefined,
    },
  };
}

/**
 * Validates and normalizes an untrusted DAG payload (from localStorage, an
 * imported network bundle, or user JSON). Returns null when the payload does
 * not contain at least one usable node.
 */
export function sanitizeDagSpec(raw: unknown): AgentDagSpec | null {
  if (!isRecord(raw)) return null;
  if (!Array.isArray(raw.nodes)) return null;

  const nodes: AgentDagNode[] = [];
  const seenIds = new Set<string>();
  for (const rawNode of raw.nodes) {
    const node = sanitizeNode(rawNode);
    if (!node || seenIds.has(node.id)) continue;
    seenIds.add(node.id);
    nodes.push(node);
  }
  if (nodes.length === 0) return null;

  const edges: AgentDagEdge[] = [];
  const seenEdges = new Set<string>();
  if (Array.isArray(raw.edges)) {
    for (const rawEdge of raw.edges) {
      if (!isRecord(rawEdge)) continue;
      const source = asString(rawEdge.source);
      const target = asString(rawEdge.target);
      if (!seenIds.has(source) || !seenIds.has(target) || source === target) continue;
      const key = `${source}->${target}`;
      if (seenEdges.has(key)) continue;
      seenEdges.add(key);
      const id = asString(rawEdge.id).trim() || `edge_${edges.length}`;
      edges.push({
        id,
        source,
        target,
        label: typeof rawEdge.label === "string" ? rawEdge.label : undefined,
      });
    }
  }

  const id = asString(raw.id).trim() || "untitled-dag";
  const name = asString(raw.name).trim() || "Untitled Agentic DAG";
  const description = asString(raw.description).trim() || `${name} (${nodes.length} nodes)`;
  return { id, name, description, nodes, edges };
}

export function parsePersistedDag(raw: string | null): AgentDagSpec | null {
  if (!raw) return null;
  try {
    return sanitizeDagSpec(JSON.parse(raw));
  } catch {
    return null;
  }
}

/**
 * Parses an imported `<id>.network.json`, `agent-manifest.json`-style bundle,
 * or `{ network: ... }` wrapper into a normalized network definition.
 */
export function parseNetworkJson(jsonText: string): CompiledNetworkJson | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const candidate = isRecord(parsed.network) ? parsed.network : parsed;
  if (!isRecord(candidate) || !isRecord(candidate.agents)) return null;

  const rawAgents = candidate.agents as Record<string, unknown>;
  const agents: CompiledNetworkJson["agents"] = {};
  for (const [agentId, rawAgent] of Object.entries(rawAgents)) {
    if (!isRecord(rawAgent)) continue;
    const downstream = Array.isArray(rawAgent.downstream)
      ? rawAgent.downstream.filter((d): d is string => typeof d === "string")
      : [];
    const tools = Array.isArray(rawAgent.tools)
      ? rawAgent.tools.filter((t): t is string => typeof t === "string")
      : [];
    agents[agentId] = {
      instructions: asString(rawAgent.instructions).trim() || agentId,
      kind: isNodeKind(rawAgent.kind) ? rawAgent.kind : "causal_agent",
      tools,
      downstream,
      ...(typeof rawAgent.peer_manifest_url === "string"
        ? { peer_manifest_url: rawAgent.peer_manifest_url }
        : {}),
      ...(typeof rawAgent.data_url === "string" && rawAgent.data_url.trim()
        ? { data_url: rawAgent.data_url.trim() }
        : {}),
      ...(typeof rawAgent.gate_approved === "boolean"
        ? { gate_approved: rawAgent.gate_approved }
        : {}),
      ...(typeof rawAgent.max_iterations === "number" && Number.isFinite(rawAgent.max_iterations)
        ? { max_iterations: Math.min(5, Math.max(1, Math.round(rawAgent.max_iterations))) }
        : {}),
      ...(typeof rawAgent.retries === "number" && Number.isFinite(rawAgent.retries)
        ? { retries: Math.min(3, Math.max(0, Math.round(rawAgent.retries))) }
        : {}),
      ...(typeof rawAgent.temperature === "number" && Number.isFinite(rawAgent.temperature)
        ? { temperature: Math.min(2, Math.max(0, rawAgent.temperature)) }
        : {}),
      ...(typeof rawAgent.max_tokens === "number" && Number.isFinite(rawAgent.max_tokens)
        ? { max_tokens: Math.min(32768, Math.max(1, Math.round(rawAgent.max_tokens))) }
        : {}),
      ...(typeof rawAgent.model === "string" && rawAgent.model.trim()
        ? { model: rawAgent.model.trim().slice(0, 120) }
        : {}),
    };
  }
  if (Object.keys(agents).length === 0) return null;

  const firstAgent = Object.keys(agents)[0];
  const front = asString(candidate.front_agent);
  return {
    id: asString(candidate.id).trim() || "imported-network",
    name: asString(candidate.name).trim() || "Imported Network",
    description:
      asString(candidate.description).trim() || "Imported from Open Agentic Web JSON",
    front_agent: front && front in agents ? front : firstAgent,
    agents,
  };
}
