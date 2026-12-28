import type { ByokConfig } from "./byok";
import { resolveChatEndpoint } from "./byok";
import { DEFAULT_FETCH_TIMEOUT_MS, fetchWithTimeout } from "./fetchTimeout";

/**
 * Standalone Open Agentic Web runtime.
 *
 * Loads a site's public `agent-manifest.json` and `<network>.network.json`,
 * then executes the agent graph entirely in the browser using BYOK or a
 * deterministic offline fallback. Kept dependency-free so it can be bundled
 * into `public/runtime/browser-runtime.js` and embedded in exported sites.
 */

export interface AgentNetworkAgent {
  instructions: string;
  kind?: string;
  tools?: string[];
  downstream?: string[];
  peer_manifest_url?: string;
  data_url?: string;
  gate_approved?: boolean;
  max_iterations?: number;
}

export interface AgentNetwork {
  id: string;
  name?: string;
  description?: string;
  front_agent: string;
  agents: Record<string, AgentNetworkAgent>;
}

export interface AgentManifest {
  spec_version?: string;
  site_name?: string;
  networks?: Array<{
    id: string;
    network_file: string;
    front_agent?: string;
  }>;
}

export interface NetworkTraceEntry {
  agentId: string;
  kind?: string;
  output: string;
  durationMs: number;
}

export interface NetworkRunResult {
  status: "completed";
  site: string;
  network: string;
  trace: NetworkTraceEntry[];
  finalOutput: string;
}

export interface RunNetworkOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  signal?: AbortSignal;
}

function resolveAgainstBase(url: string, base: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  try {
    return new URL(url, base).toString();
  } catch {
    return url;
  }
}

function documentBase(): string {
  if (typeof location !== "undefined" && location.href) return location.href;
  return "http://localhost/";
}

/**
 * Deterministic topological order (Kahn). Nodes participating in cycles are
 * appended at the end so a malformed network still produces partial output
 * instead of hanging.
 */
export function orderAgents(network: AgentNetwork): string[] {
  const ids = Object.keys(network.agents);
  const byId = new Set(ids);
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();

  for (const id of ids) {
    inDegree.set(id, 0);
    adj.set(id, []);
  }
  for (const id of ids) {
    const downstream = network.agents[id].downstream ?? [];
    for (const target of downstream) {
      if (!byId.has(target)) continue;
      adj.get(id)!.push(target);
      inDegree.set(target, (inDegree.get(target) ?? 0) + 1);
    }
  }

  // Start from front_agent when possible for stable tie-breaking.
  const roots = ids.filter((id) => (inDegree.get(id) ?? 0) === 0);
  const front = network.front_agent;
  const queue = roots.includes(front)
    ? [front, ...roots.filter((id) => id !== front)]
    : roots;
  const ordered: string[] = [];
  const seen = new Set<string>();

  while (queue.length > 0) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    ordered.push(id);
    for (const next of adj.get(id) ?? []) {
      const deg = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, deg);
      if (deg === 0) queue.push(next);
    }
  }

  for (const id of ids) {
    if (!seen.has(id)) ordered.push(id);
  }
  return ordered;
}

function buildUpstreamContext(network: AgentNetwork, agentId: string, outputs: Map<string, string>): string {
  const parts: string[] = [];
  for (const [sourceId, source] of Object.entries(network.agents)) {
    if ((source.downstream ?? []).includes(agentId)) {
      const out = outputs.get(sourceId);
      if (out) parts.push(`[${sourceId}]: ${out}`);
    }
  }
  return parts.join("\n\n");
}

export async function runAgentNetwork(
  manifestUrl: string,
  inputPrompt: string,
  byokConfig: Partial<ByokConfig> | null = { provider: "demo" },
  networkId: string | null = null,
  options: RunNetworkOptions = {}
): Promise<NetworkRunResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const base = documentBase();

  const manifestRes = await fetchWithTimeout(fetchImpl, manifestUrl, {}, timeoutMs, options.signal);
  if (!manifestRes.ok) {
    throw new Error(`Failed to load agent manifest from ${manifestUrl}`);
  }
  const manifest = (await manifestRes.json()) as AgentManifest;
  const networks = manifest.networks ?? [];
  const targetNetworkMeta =
    (networkId ? networks.find((n) => n.id === networkId) : networks[0]) ?? null;

  if (!targetNetworkMeta) {
    throw new Error("No matching network found in agent-manifest.json");
  }

  const networkUrl = resolveAgainstBase(targetNetworkMeta.network_file, resolveAgainstBase(manifestUrl, base));
  const netRes = await fetchWithTimeout(fetchImpl, networkUrl, {}, timeoutMs, options.signal);
  if (!netRes.ok) {
    throw new Error(`Failed to load network file: ${targetNetworkMeta.network_file}`);
  }
  const network = (await netRes.json()) as AgentNetwork;
  const agents = network.agents ?? {};
  if (!network.front_agent || Object.keys(agents).length === 0) {
    throw new Error("Network definition has no agents or front_agent");
  }

  const orderedIds = orderAgents(network);
  const outputs = new Map<string, string>();
  const trace: NetworkTraceEntry[] = [];
  let context = String(inputPrompt ?? "");

  for (const agentId of orderedIds) {
    const agent = agents[agentId];
    if (!agent) continue;

    const started = Date.now();

    if (agent.kind === "gate" && agent.gate_approved !== true) {
      throw new Error(
        `Approval Gate "${agentId}" blocked execution. Approve the gate in the source DAG to continue.`
      );
    }

    let prefix = "";
    if (agent.peer_manifest_url) {
      try {
        const peerUrl = resolveAgainstBase(agent.peer_manifest_url, base);
        const peerRes = await fetchWithTimeout(fetchImpl, peerUrl, {}, timeoutMs, options.signal);
        if (peerRes.ok) {
          const peerManifest = (await peerRes.json()) as AgentManifest;
          prefix += `[Peer: ${peerManifest.site_name ?? agent.peer_manifest_url}] ${(peerManifest.networks ?? []).length} network(s). `;
        }
      } catch {
        prefix += `[Peer unreachable: ${agent.peer_manifest_url}] `;
      }
    }

    if (agent.kind === "data_fetch" && agent.data_url) {
      try {
        const dataUrl = resolveAgainstBase(agent.data_url, base);
        const dataRes = await fetchWithTimeout(fetchImpl, dataUrl, {}, timeoutMs, options.signal);
        if (dataRes.ok) {
          const rawText = await dataRes.text();
          prefix += `[Live Data from ${agent.data_url}]:\n${rawText.slice(0, 1500)}\n\n`;
        } else {
          prefix += `[Data Fetch HTTP ${dataRes.status} from ${agent.data_url}] `;
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : "unknown error";
        prefix += `[Data Fetch failed for ${agent.data_url}: ${reason}] `;
      }
    }

    const upstream = buildUpstreamContext(network, agentId, outputs);
    const userContent = [context, upstream ? `Upstream Context:\n${upstream}` : ""]
      .filter(Boolean)
      .join("\n\n");

    const produceOnce = async (promptText: string): Promise<string> => {
      if (!byokConfig || byokConfig.provider === "demo" || !byokConfig.baseUrl) {
        return `[Demo Runtime] ${agentId}: ${agent.instructions}`;
      }
      const config: ByokConfig = {
        provider: byokConfig.provider ?? "openai",
        apiKey: byokConfig.apiKey ?? "",
        baseUrl: byokConfig.baseUrl,
        model: byokConfig.model ?? "gpt-4o-mini",
      };
      const endpoint = resolveChatEndpoint(config);
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (config.apiKey.trim()) {
        headers["Authorization"] = `Bearer ${config.apiKey.trim()}`;
      }
      const fetchedPayload = prefix.trim();
      const promptWithPayload = fetchedPayload
        ? `${promptText}\n\nFetched Live Payload:\n${fetchedPayload}`
        : promptText;
      const llmRes = await fetchWithTimeout(
        fetchImpl,
        endpoint,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            model: config.model,
            messages: [
              { role: "system", content: agent.instructions },
              { role: "user", content: promptWithPayload },
            ],
            temperature: 0.3,
          }),
        },
        timeoutMs,
        options.signal
      );
      if (!llmRes.ok) {
        throw new Error(`BYOK LLM error (${llmRes.status}) at agent "${agentId}"`);
      }
      const llmJson = (await llmRes.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return llmJson.choices?.[0]?.message?.content?.trim() ?? "";
    };

    let output = prefix;
    if (agent.kind === "loop") {
      const rawIterations = agent.max_iterations ?? 2;
      const maxIterations = Math.min(
        5,
        Math.max(1, Number.isFinite(rawIterations) ? Math.round(rawIterations) : 2)
      );
      const parts: string[] = [];
      let previous = "";
      for (let i = 1; i <= maxIterations; i++) {
        const prompt =
          i === 1
            ? userContent
            : `${userContent}\n\nPrevious iteration output:\n${previous}\n\nRefine or continue the solution.`;
        const out = await produceOnce(prompt);
        if (i > 1 && out === previous) break;
        parts.push(`[Iteration ${i}/${maxIterations}]\n${out}`);
        previous = out;
      }
      output += parts.join("\n\n");
    } else {
      output += await produceOnce(userContent);
    }

    outputs.set(agentId, output);
    trace.push({ agentId, kind: agent.kind, output, durationMs: Date.now() - started });
    context = `${context}\n\n[${agentId}]: ${output}`;
  }

  return {
    status: "completed",
    site: manifest.site_name ?? "Open Agentic Site",
    network: network.id,
    trace,
    finalOutput: trace[trace.length - 1]?.output ?? "",
  };
}
