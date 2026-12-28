import type { ByokConfig } from "./byok";
import { ByokRequestError, resolveChatEndpoint } from "./byok";
import {
  DEFAULT_FETCH_TIMEOUT_MS,
  RequestTimeoutError,
  fetchWithTimeout,
} from "./fetchTimeout";
import { estimateUsageCost } from "./pricing";
import { consumeSseResponseBody } from "./sse";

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
  retries?: number;
  temperature?: number;
  max_tokens?: number;
  model?: string;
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
  tokens?: number;
  promptTokens?: number;
  completionTokens?: number;
  costUsd?: number;
}

export interface NetworkRunResult {
  status: "completed";
  site: string;
  network: string;
  trace: NetworkTraceEntry[];
  finalOutput: string;
  totalTokens?: number;
  totalCostUsd?: number;
}

export interface RunNetworkOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  signal?: AbortSignal;
  retryDelayMs?: number;
  /** Receives streamed LLM deltas: (agentId, delta, accumulated for current call). */
  onToken?: (agentId: string, delta: string, accumulated: string) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Validates and normalizes an untrusted agent-manifest.json payload. */
export function normalizeManifest(raw: unknown): AgentManifest {
  if (!isRecord(raw)) {
    throw new Error("Invalid agent-manifest.json: expected a JSON object");
  }
  const networksRaw = Array.isArray(raw.networks) ? raw.networks : [];
  const networks: NonNullable<AgentManifest["networks"]> = [];
  for (const entry of networksRaw) {
    if (!isRecord(entry)) continue;
    if (typeof entry.id !== "string" || typeof entry.network_file !== "string") continue;
    if (!entry.id.trim() || !entry.network_file.trim()) continue;
    networks.push({
      id: entry.id,
      network_file: entry.network_file,
      ...(typeof entry.front_agent === "string" ? { front_agent: entry.front_agent } : {}),
    });
  }
  return {
    ...(typeof raw.spec_version === "string" ? { spec_version: raw.spec_version } : {}),
    ...(typeof raw.site_name === "string" ? { site_name: raw.site_name } : {}),
    networks,
  };
}

/** Validates and normalizes an untrusted network JSON payload. */
export function normalizeNetwork(raw: unknown): AgentNetwork {
  if (!isRecord(raw) || !isRecord(raw.agents)) {
    throw new Error("Invalid network definition: missing agents object");
  }
  const agents: Record<string, AgentNetworkAgent> = {};
  for (const [agentId, value] of Object.entries(raw.agents)) {
    if (!isRecord(value)) continue;
    const downstream = Array.isArray(value.downstream)
      ? value.downstream.filter((d): d is string => typeof d === "string" && d !== agentId)
      : [];
    const tools = Array.isArray(value.tools)
      ? value.tools.filter((t): t is string => typeof t === "string")
      : [];
    const instructions =
      typeof value.instructions === "string" && value.instructions.trim()
        ? value.instructions
        : agentId;
    agents[agentId] = {
      instructions,
      tools,
      downstream,
      ...(typeof value.kind === "string" ? { kind: value.kind } : {}),
      ...(typeof value.peer_manifest_url === "string" && value.peer_manifest_url
        ? { peer_manifest_url: value.peer_manifest_url }
        : {}),
      ...(typeof value.data_url === "string" && value.data_url ? { data_url: value.data_url } : {}),
      ...(typeof value.gate_approved === "boolean" ? { gate_approved: value.gate_approved } : {}),
      ...(typeof value.max_iterations === "number" && Number.isFinite(value.max_iterations)
        ? { max_iterations: value.max_iterations }
        : {}),
      ...(typeof value.retries === "number" && Number.isFinite(value.retries)
        ? { retries: Math.min(3, Math.max(0, Math.round(value.retries))) }
        : {}),
      ...(typeof value.temperature === "number" && Number.isFinite(value.temperature)
        ? { temperature: Math.min(2, Math.max(0, value.temperature)) }
        : {}),
      ...(typeof value.max_tokens === "number" && Number.isFinite(value.max_tokens)
        ? { max_tokens: Math.min(32768, Math.max(1, Math.round(value.max_tokens))) }
        : {}),
      ...(typeof value.model === "string" && value.model.trim()
        ? { model: value.model.trim().slice(0, 120) }
        : {}),
    };
  }
  const ids = Object.keys(agents);
  if (ids.length === 0) {
    throw new Error("Invalid network definition: no valid agents found");
  }
  const validIds = new Set(ids);
  for (const agent of Object.values(agents)) {
    agent.downstream = (agent.downstream ?? []).filter((target) => validIds.has(target));
  }
  const front =
    typeof raw.front_agent === "string" && validIds.has(raw.front_agent)
      ? raw.front_agent
      : ids[0];
  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id : "network",
    ...(typeof raw.name === "string" ? { name: raw.name } : {}),
    ...(typeof raw.description === "string" ? { description: raw.description } : {}),
    front_agent: front,
    agents,
  };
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

export function isRetryableNetworkError(err: unknown): boolean {
  if (err instanceof ByokRequestError) return err.retryable;
  if (err instanceof RequestTimeoutError) return true;
  if (err instanceof DOMException && err.name === "AbortError") return false;
  if (err instanceof Error) {
    if (err.message.startsWith("Approval Gate")) return false;
    if (err.message.startsWith("Invalid LLM base URL")) return false;
    return true;
  }
  return false;
}

function delayMs(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

interface ParsedNetworkUsage {
  totalTokens: number;
  promptTokens?: number;
  completionTokens?: number;
}

function parseNetworkUsage(raw: unknown): ParsedNetworkUsage | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const record = raw as Record<string, unknown>;
  const num = (v: unknown): number | undefined =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined;
  const explicitTotal = num(record.total_tokens);
  const prompt = num(record.prompt_tokens);
  const completion = num(record.completion_tokens);
  const computedTotal =
    explicitTotal ?? (prompt !== undefined || completion !== undefined ? (prompt ?? 0) + (completion ?? 0) : undefined);
  if (computedTotal === undefined) return undefined;
  return {
    totalTokens: computedTotal,
    ...(prompt !== undefined ? { promptTokens: prompt } : {}),
    ...(completion !== undefined ? { completionTokens: completion } : {}),
  };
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
  const manifest = normalizeManifest(await manifestRes.json());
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
  const network = normalizeNetwork(await netRes.json());
  const agents = network.agents;

  const orderedIds = orderAgents(network);
  const outputs = new Map<string, string>();
  const trace: NetworkTraceEntry[] = [];
  let totalTokens = 0;
  let totalCostUsd = 0;
  let hasCostEstimate = false;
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

    const rawRetries = agent.retries ?? 0;
    const maxRetries = Math.min(
      3,
      Math.max(0, Number.isFinite(rawRetries) ? Math.floor(rawRetries) : 0)
    );
    const retryDelay = options.retryDelayMs ?? 200;
    const fetchWithRetry = async (url: string): Promise<Response> => {
      let attempt = 0;
      for (;;) {
        attempt += 1;
        try {
          const res = await fetchWithTimeout(fetchImpl, url, {}, timeoutMs, options.signal);
          if ((res.status === 429 || res.status >= 500) && attempt <= maxRetries && !options.signal?.aborted) {
            await delayMs(retryDelay * attempt);
            continue;
          }
          return res;
        } catch (err) {
          if (
            attempt <= maxRetries &&
            isRetryableNetworkError(err) &&
            !options.signal?.aborted
          ) {
            await delayMs(retryDelay * attempt);
            continue;
          }
          throw err;
        }
      }
    };

    let prefix = "";
    if (agent.peer_manifest_url) {
      try {
        const peerUrl = resolveAgainstBase(agent.peer_manifest_url, base);
        const peerRes = await fetchWithRetry(peerUrl);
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
        const dataRes = await fetchWithRetry(dataUrl);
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

    const produceOnce = async (
      promptText: string
    ): Promise<{
      text: string;
      tokens?: number;
      promptTokens?: number;
      completionTokens?: number;
    }> => {
      if (!byokConfig || byokConfig.provider === "demo" || !byokConfig.baseUrl) {
        return { text: `[Demo Runtime] ${agentId}: ${agent.instructions}` };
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
      const wantsStream = typeof options.onToken === "function";
      const effectiveModel =
        typeof agent.model === "string" && agent.model.trim()
          ? agent.model.trim()
          : config.model;
      const requestBody: Record<string, unknown> = {
        model: effectiveModel,
        messages: [
          { role: "system", content: agent.instructions },
          { role: "user", content: promptWithPayload },
        ],
        temperature:
          typeof agent.temperature === "number" && Number.isFinite(agent.temperature)
            ? Math.min(2, Math.max(0, agent.temperature))
            : 0.3,
      };
      if (
        typeof agent.max_tokens === "number" &&
        Number.isFinite(agent.max_tokens) &&
        agent.max_tokens > 0
      ) {
        requestBody.max_tokens = Math.min(32768, Math.max(1, Math.round(agent.max_tokens)));
      }
      if (wantsStream) {
        requestBody.stream = true;
        requestBody.stream_options = { include_usage: true };
      }
      const llmRes = await fetchWithTimeout(
        fetchImpl,
        endpoint,
        {
          method: "POST",
          headers,
          body: JSON.stringify(requestBody),
        },
        timeoutMs,
        options.signal
      );
      if (!llmRes.ok) {
        throw new ByokRequestError(
          llmRes.status,
          `BYOK LLM error (${llmRes.status}) at agent "${agentId}"`
        );
      }
      const contentType = llmRes.headers.get("content-type")?.toLowerCase() ?? "";
      let text = "";
      let rawUsage: unknown = undefined;
      if (wantsStream && contentType.includes("text/event-stream") && llmRes.body) {
        const streamed = await consumeSseResponseBody(
          llmRes.body,
          (delta, accumulated) => options.onToken!(agentId, delta, accumulated),
          { signal: options.signal }
        );
        text = streamed.content.trim();
        rawUsage = streamed.usage;
      } else {
        const llmJson = (await llmRes.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
          usage?: unknown;
        };
        text = llmJson.choices?.[0]?.message?.content?.trim() ?? "";
        rawUsage = llmJson.usage;
      }
      const usage = parseNetworkUsage(rawUsage);
      return {
        text,
        ...(usage !== undefined
          ? {
              tokens: usage.totalTokens,
              ...(usage.promptTokens !== undefined ? { promptTokens: usage.promptTokens } : {}),
              ...(usage.completionTokens !== undefined
                ? { completionTokens: usage.completionTokens }
                : {}),
            }
          : {}),
      };
    };

    const produceWithRetries = async (
      promptText: string
    ): Promise<{
      text: string;
      tokens?: number;
      promptTokens?: number;
      completionTokens?: number;
    }> => {
      let attempt = 0;
      for (;;) {
        attempt += 1;
        try {
          return await produceOnce(promptText);
        } catch (err) {
          if (
            attempt > maxRetries ||
            !isRetryableNetworkError(err) ||
            options.signal?.aborted
          ) {
            throw err;
          }
          await delayMs(retryDelay * attempt);
          if (options.signal?.aborted) throw err;
        }
      }
    };

    let output = prefix;
    let agentTokens = 0;
    let agentPromptTokens = 0;
    let agentCompletionTokens = 0;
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
        const out = await produceWithRetries(prompt);
        agentTokens += out.tokens ?? 0;
        agentPromptTokens += out.promptTokens ?? 0;
        agentCompletionTokens += out.completionTokens ?? 0;
        if (i > 1 && out.text === previous) break;
        parts.push(`[Iteration ${i}/${maxIterations}]\n${out.text}`);
        previous = out.text;
      }
      output += parts.join("\n\n");
    } else {
      const out = await produceWithRetries(userContent);
      agentTokens += out.tokens ?? 0;
      agentPromptTokens += out.promptTokens ?? 0;
      agentCompletionTokens += out.completionTokens ?? 0;
      output += out.text;
    }

    const agentCostModel =
      typeof agent.model === "string" && agent.model.trim()
        ? agent.model.trim()
        : byokConfig?.model;
    const agentCostUsd = estimateUsageCost(agentCostModel, {
      promptTokens: agentPromptTokens || undefined,
      completionTokens: agentCompletionTokens || undefined,
      totalTokens: agentTokens || undefined,
    });
    if (agentCostUsd !== undefined) {
      hasCostEstimate = true;
      totalCostUsd += agentCostUsd;
    }
    totalTokens += agentTokens;
    outputs.set(agentId, output);
    trace.push({
      agentId,
      kind: agent.kind,
      output,
      durationMs: Date.now() - started,
      ...(agentTokens > 0 ? { tokens: agentTokens } : {}),
      ...(agentPromptTokens > 0 ? { promptTokens: agentPromptTokens } : {}),
      ...(agentCompletionTokens > 0 ? { completionTokens: agentCompletionTokens } : {}),
      ...(agentCostUsd !== undefined ? { costUsd: agentCostUsd } : {}),
    });
    context = `${context}\n\n[${agentId}]: ${output}`;
  }

  return {
    status: "completed",
    site: manifest.site_name ?? "Open Agentic Site",
    network: network.id,
    trace,
    finalOutput: trace[trace.length - 1]?.output ?? "",
    ...(totalTokens > 0 ? { totalTokens } : {}),
    ...(hasCostEstimate ? { totalCostUsd } : {}),
  };
}
