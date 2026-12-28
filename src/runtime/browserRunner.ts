import type { AgentDagEdge, AgentDagNode, AgentDagSpec, AgentNodeKind, NodeRunStatus } from "../types/dag";
import {
  ByokRequestError,
  callByokChat,
  callByokChatWithUsage,
  type ByokConfig,
} from "./byok";
import { DEFAULT_FETCH_TIMEOUT_MS, RequestTimeoutError, fetchWithTimeout } from "./fetchTimeout";
import { layoutDagNodes } from "../utils/layoutDag";
import { estimateUsageCost } from "./pricing";
import { normalizeManifest } from "./networkRuntime";

export interface NodeRunLog {
  nodeId: string;
  label: string;
  status: NodeRunStatus;
  durationMs: number;
  output: string;
  /** Number of attempts made (1 + retries used). */
  attempts?: number;
  /** Total LLM tokens reported by the provider, when available. */
  tokens?: number;
  /** Prompt/input tokens reported by the provider, when available. */
  promptTokens?: number;
  /** Completion/output tokens reported by the provider, when available. */
  completionTokens?: number;
  /** Estimated USD cost based on the configured model's list price. */
  costUsd?: number;
}

export interface ExecuteDagOptions {
  /** Cancels in-flight fetches/LLM calls and prevents new nodes from starting. */
  signal?: AbortSignal;
  /** Per-request timeout for data fetches and LLM calls. */
  timeoutMs?: number;
  /** Injectable fetch implementation for tests. */
  fetchImpl?: typeof fetch;
  /** Base backoff delay between retries (multiplied by attempt number). */
  retryDelayMs?: number;
  /**
   * Receives incremental streamed LLM output while a node is running.
   * `accumulated` is the text received for the current attempt/iteration.
   */
  onToken?: (nodeId: string, delta: string, accumulated: string) => void;
}

export function isRetryableNodeError(err: unknown): boolean {
  if (err instanceof ByokRequestError) return err.retryable;
  if (err instanceof RequestTimeoutError) return true;
  if (err instanceof DOMException && err.name === "AbortError") return false;
  if (err instanceof Error) {
    if (err.name === "AbortError" || err.name === "TimeoutError") return true;
    const msg = err.message;
    if (msg.startsWith("Approval Gate")) return false;
    if (msg.startsWith("Invalid LLM base URL")) return false;
    // Network/fetch failures are transient; validation-style errors are not.
    return true;
  }
  return false;
}

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

const ALLOWED_NODE_KINDS: readonly AgentNodeKind[] = [
  "trigger",
  "data_fetch",
  "peer_agentic_site",
  "causal_agent",
  "loop",
  "gate",
  "output",
];

function isAgentNodeKind(kind: unknown): kind is AgentNodeKind {
  return typeof kind === "string" && (ALLOWED_NODE_KINDS as readonly string[]).includes(kind);
}

interface DagAnalysis {
  ordered: AgentDagNode[];
  cyclicIds: string[];
  deps: Map<string, string[]>;
  dependents: Map<string, string[]>;
}

/**
 * Topologically orders DAG nodes (Kahn) so upstream outputs flow into
 * downstream nodes, and reports nodes that participate in cycles.
 */
function analyzeDag(nodes: AgentDagNode[], edges: AgentDagEdge[]): DagAnalysis {
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  const deps = new Map<string, string[]>();
  const byId = new Map(nodes.map((n) => [n.id, n]));

  for (const n of nodes) {
    inDegree.set(n.id, 0);
    dependents.set(n.id, []);
    deps.set(n.id, []);
  }
  for (const e of edges) {
    if (e.source === e.target) continue;
    if (byId.has(e.source) && byId.has(e.target)) {
      dependents.get(e.source)!.push(e.target);
      deps.get(e.target)!.push(e.source);
      inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
    }
  }

  const queue = nodes.filter((n) => (inDegree.get(n.id) ?? 0) === 0).map((n) => n.id);
  const ordered: AgentDagNode[] = [];
  const resolved = new Set<string>();

  while (queue.length > 0) {
    const id = queue.shift()!;
    const node = byId.get(id);
    if (node) ordered.push(node);
    resolved.add(id);

    for (const next of dependents.get(id) ?? []) {
      const deg = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, deg);
      if (deg === 0) queue.push(next);
    }
  }

  const cyclicIds: string[] = [];
  for (const n of nodes) {
    if (!resolved.has(n.id)) {
      cyclicIds.push(n.id);
      ordered.push(n);
    }
  }
  return { ordered, cyclicIds, deps, dependents };
}

/**
 * Executes an AgentDagSpec directly in the browser using BYOK or Demo mode.
 * Independent branches run concurrently; a failing node propagates failure to
 * all downstream dependents instead of leaving them stuck in "queued".
 */
export async function executeDagInBrowser(
  dag: AgentDagSpec,
  userInput: string,
  byok: ByokConfig,
  onNodeStatus: (nodeId: string, status: NodeRunStatus, output?: string) => void,
  options: ExecuteDagOptions = {}
): Promise<NodeRunLog[]> {
  const { ordered, cyclicIds, deps, dependents } = analyzeDag(dag.nodes, dag.edges);
  const orderIndex = new Map(ordered.map((n, i) => [n.id, i]));
  const labelById = new Map(dag.nodes.map((n) => [n.id, n.data.label]));
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;

  const pending = new Set(dag.nodes.map((n) => n.id));
  const completed = new Set<string>();
  const failed = new Set<string>();
  const outputs = new Map<string, string>();
  const logByNode = new Map<string, NodeRunLog>();
  const cyclicSet = new Set(cyclicIds);

  let abortRequested = Boolean(options.signal?.aborted);
  const onAbort = () => {
    abortRequested = true;
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });

  for (const node of ordered) {
    onNodeStatus(node.id, "queued");
  }

  const recordFailure = (
    nodeId: string,
    output: string,
    durationMs: number,
    attempts?: number
  ) => {
    onNodeStatus(nodeId, "failed", output);
    logByNode.set(nodeId, {
      nodeId,
      label: labelById.get(nodeId) ?? nodeId,
      status: "failed",
      durationMs,
      output,
      ...(attempts !== undefined ? { attempts } : {}),
    });
  };

  const failDownstream = (parentId: string) => {
    for (const depId of dependents.get(parentId) ?? []) {
      if (!pending.has(depId)) continue;
      pending.delete(depId);
      failed.add(depId);
      const reason = `Skipped: upstream node "${labelById.get(parentId) ?? parentId}" failed.`;
      recordFailure(depId, reason, 0);
      failDownstream(depId);
    }
  };

  const runNode = async (
    node: AgentDagNode
  ): Promise<{
    output: string;
    tokens?: number;
    promptTokens?: number;
    completionTokens?: number;
    costUsd?: number;
  }> => {
    const parentOutputs = (deps.get(node.id) ?? [])
      .map((source) => `${source}: ${outputs.get(source) ?? ""}`)
      .filter((line) => !line.endsWith(": "))
      .join("\n\n");

    const combinedPrompt = [
      `Goal/Input: ${userInput || dag.description}`,
      parentOutputs ? `Upstream Context:\n${parentOutputs}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    if (node.data.kind === "gate" && node.data.gateApproved !== true) {
      throw new Error(
        `Approval Gate "${node.data.label}" blocked execution. Approve the gate in the node inspector to continue.`
      );
    }

    const rawAuxRetries = node.data.retries ?? 0;
    const maxAuxRetries = Math.min(
      3,
      Math.max(0, Number.isFinite(rawAuxRetries) ? Math.floor(rawAuxRetries) : 0)
    );
    const auxRetryDelay = options.retryDelayMs ?? 250;
    const fetchAuxWithRetry = async (url: string): Promise<Response> => {
      let attempt = 0;
      for (;;) {
        attempt += 1;
        try {
          const res = await fetchWithTimeout(fetchImpl, url, {}, timeoutMs, options.signal);
          if (
            (res.status === 429 || res.status >= 500) &&
            attempt <= maxAuxRetries &&
            !options.signal?.aborted
          ) {
            await waitWithAbort(auxRetryDelay * attempt, options.signal);
            if (options.signal?.aborted) return res;
            continue;
          }
          return res;
        } catch (err) {
          if (
            attempt <= maxAuxRetries &&
            isRetryableNodeError(err) &&
            !options.signal?.aborted
          ) {
            await waitWithAbort(auxRetryDelay * attempt, options.signal);
            if (options.signal?.aborted) throw err;
            continue;
          }
          throw err;
        }
      }
    };

    let result = "";

    if (node.data.kind === "data_fetch" && node.data.dataUrl) {
      try {
        const dataRes = await fetchAuxWithRetry(node.data.dataUrl);
        if (dataRes.ok) {
          const rawText = await dataRes.text();
          result += `[Live Data from ${node.data.dataUrl}]:\n${rawText.slice(0, 1500)}\n\n`;
        } else {
          result += `[Data Fetch HTTP ${dataRes.status} from ${node.data.dataUrl}] `;
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : "unknown error";
        result += `[Data Fetch failed for ${node.data.dataUrl}: ${reason}] `;
      }
    }

    if (node.data.kind === "peer_agentic_site" && node.data.peerManifestUrl) {
      try {
        const res = await fetchAuxWithRetry(node.data.peerManifestUrl);
        if (res.ok) {
          const manifest = normalizeManifest(await res.json());
          const networkIds = (manifest.networks ?? []).map((n) => n.id);
          result += `Discovered peer site "${manifest.site_name ?? "unknown"}" (${networkIds.length} network(s)${
            networkIds.length > 0 ? `: ${networkIds.join(", ")}` : ""
          }). `;
        } else {
          result += `[Peer manifest HTTP ${res.status} for ${node.data.peerManifestUrl}] `;
        }
      } catch {
        result += `Peer manifest fetch skipped/blocked by CORS (${node.data.peerManifestUrl}). `;
      }
    }

    const basePrompt = result
      ? `${combinedPrompt}\n\nFetched Live Payload:\n${result}`
      : combinedPrompt;
    const overrideModel =
      typeof node.data.modelOverride === "string" && node.data.modelOverride.trim()
        ? node.data.modelOverride.trim()
        : undefined;
    const effectiveModel = overrideModel ?? byok.model;
    let tokensUsed = 0;
    let promptTokensUsed = 0;
    let completionTokensUsed = 0;
    const buildUsageFields = () => {
      const costUsd = estimateUsageCost(effectiveModel, {
        promptTokens: promptTokensUsed,
        completionTokens: completionTokensUsed,
        totalTokens: tokensUsed,
      });
      return {
        ...(tokensUsed > 0 ? { tokens: tokensUsed } : {}),
        ...(promptTokensUsed > 0 ? { promptTokens: promptTokensUsed } : {}),
        ...(completionTokensUsed > 0 ? { completionTokens: completionTokensUsed } : {}),
        ...(costUsd !== undefined ? { costUsd } : {}),
      };
    };

    const buildTokenCallback = () => {
      if (!options.onToken) return undefined;
      let accumulated = "";
      return (delta: string) => {
        accumulated += delta;
        options.onToken!(node.id, delta, accumulated);
      };
    };

    if (node.data.kind === "loop") {
      const rawIterations = node.data.maxIterations ?? 2;
      const maxIterations = Math.min(
        5,
        Math.max(1, Number.isFinite(rawIterations) ? Math.round(rawIterations) : 2)
      );
      const iterationOutputs: string[] = [];
      let previous = "";
      for (let i = 1; i <= maxIterations; i++) {
        const prompt =
          i === 1
            ? basePrompt
            : `${basePrompt}\n\nPrevious iteration output:\n${previous}\n\nRefine or continue the solution.`;
        const out = await callByokChatWithUsage(
          byok,
          node.data.instructions ?? node.data.label,
          prompt,
          {
            signal: options.signal,
            timeoutMs,
            fetchImpl,
            onToken: buildTokenCallback(),
            temperature: node.data.temperature,
            maxTokens: node.data.maxTokens,
            model: overrideModel,
          }
        );
        tokensUsed += out.usage?.totalTokens ?? 0;
        promptTokensUsed += out.usage?.promptTokens ?? 0;
        completionTokensUsed += out.usage?.completionTokens ?? 0;
        if (i > 1 && out.content === previous) {
          // Stable output: no need to burn further iterations.
          break;
        }
        iterationOutputs.push(`[Iteration ${i}/${maxIterations}]\n${out.content}`);
        previous = out.content;
      }
      return {
        output: result + iterationOutputs.join("\n\n"),
        ...buildUsageFields(),
      };
    }

    const llmOut = await callByokChatWithUsage(
      byok,
      node.data.instructions ?? node.data.label,
      basePrompt,
      {
        signal: options.signal,
        timeoutMs,
        fetchImpl,
        onToken: buildTokenCallback(),
        temperature: node.data.temperature,
        maxTokens: node.data.maxTokens,
        model: overrideModel,
      }
    );
    tokensUsed += llmOut.usage?.totalTokens ?? 0;
    promptTokensUsed += llmOut.usage?.promptTokens ?? 0;
    completionTokensUsed += llmOut.usage?.completionTokens ?? 0;
    return {
      output: result + llmOut.content,
      ...buildUsageFields(),
    };
  };

  try {
    while (pending.size > 0) {
      // Surface cycle nodes immediately rather than waiting forever.
      for (const id of [...pending]) {
        if (cyclicSet.has(id)) {
          pending.delete(id);
          failed.add(id);
          const reason = "DAG contains a cycle; node cannot be executed.";
          recordFailure(id, reason, 0);
          failDownstream(id);
        }
      }
      if (pending.size === 0) break;

      const ready = [...pending].filter((id) =>
        (deps.get(id) ?? []).every((dep) => completed.has(dep))
      );

      if (ready.length === 0) {
        // Unreachable in an acyclic graph; guard against corrupt input.
        for (const id of [...pending]) {
          pending.delete(id);
          failed.add(id);
          recordFailure(id, "Blocked: node dependencies could not be resolved.", 0);
        }
        break;
      }

      if (abortRequested) {
        for (const id of [...pending]) {
          pending.delete(id);
          failed.add(id);
          recordFailure(id, "Run aborted.", 0);
        }
        break;
      }

      await Promise.all(
        ready.map(async (id) => {
          if (!pending.has(id)) return;
          pending.delete(id);
          const node = ordered.find((n) => n.id === id);
          if (!node) return;

          const start = performance.now();
          onNodeStatus(id, "running");

          const rawRetries = node.data.retries ?? 0;
          const maxRetries = Math.min(
            3,
            Math.max(0, Number.isFinite(rawRetries) ? Math.floor(rawRetries) : 0)
          );
          const maxAttempts = 1 + maxRetries;
          let attempts = 0;
          let success = false;
          let result = "";
          let tokens: number | undefined;
          let promptTokens: number | undefined;
          let completionTokens: number | undefined;
          let costUsd: number | undefined;
          let lastError: unknown = null;

          while (attempts < maxAttempts) {
            attempts += 1;
            try {
              const runResult = await runNode(node);
              result = runResult.output;
              tokens = runResult.tokens;
              promptTokens = runResult.promptTokens;
              completionTokens = runResult.completionTokens;
              costUsd = runResult.costUsd;
              success = true;
              break;
            } catch (err) {
              lastError = err;
              if (attempts >= maxAttempts || !isRetryableNodeError(err) || options.signal?.aborted) {
                break;
              }
              const waitMs = (options.retryDelayMs ?? 250) * attempts;
              if (waitMs > 0) await waitWithAbort(waitMs, options.signal);
              if (options.signal?.aborted) break;
            }
          }

          const durationMs = Math.round(performance.now() - start);
          if (success) {
            outputs.set(id, result);
            completed.add(id);
            onNodeStatus(id, "success", result);
            logByNode.set(id, {
              nodeId: id,
              label: node.data.label,
              status: "success",
              durationMs,
              output: result,
              attempts,
              ...(tokens !== undefined ? { tokens } : {}),
              ...(promptTokens !== undefined ? { promptTokens } : {}),
              ...(completionTokens !== undefined ? { completionTokens } : {}),
              ...(costUsd !== undefined ? { costUsd } : {}),
            });
          } else {
            const msg = lastError instanceof Error ? lastError.message : String(lastError);
            failed.add(id);
            recordFailure(id, msg, durationMs, attempts);
            failDownstream(id);
          }
        })
      );
    }
  } finally {
    options.signal?.removeEventListener("abort", onAbort);
  }

  return [...logByNode.values()].sort(
    (a, b) => (orderIndex.get(a.nodeId) ?? 0) - (orderIndex.get(b.nodeId) ?? 0)
  );
}

/**
 * Generates a typed DAG from a natural-language goal (using BYOK if configured,
 * or a fast deterministic multi-stage causal DAG builder in Demo mode).
 */
export async function generateDagFromPrompt(
  prompt: string,
  byok: ByokConfig,
  options: Pick<ExecuteDagOptions, "signal" | "timeoutMs" | "fetchImpl"> = {}
): Promise<AgentDagSpec> {
  if (byok.provider !== "demo") {
    try {
      const raw = await callByokChat(
        byok,
        `You are a DAG architect. Return ONLY valid JSON with shape:
{"name":"string","description":"string","nodes":[{"id":"snake_case","kind":"trigger|data_fetch|peer_agentic_site|causal_agent|loop|gate|output","label":"string","instructions":"string"}],"edges":[{"source":"id","target":"id","label":"string"}]}`,
        prompt,
        { signal: options.signal, timeoutMs: options.timeoutMs, fetchImpl: options.fetchImpl }
      );
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as {
          name?: string;
          description?: string;
          nodes?: Array<{
            id?: unknown;
            kind?: unknown;
            label?: unknown;
            instructions?: unknown;
          }>;
          edges?: Array<{
            source?: unknown;
            target?: unknown;
            label?: unknown;
          }>;
        };
        if (parsed.nodes?.length && Array.isArray(parsed.edges)) {
          const usedIds = new Set<string>();
          const nodes: AgentDagNode[] = [];
          for (const n of parsed.nodes) {
            const baseId =
              typeof n.id === "string" && n.id.trim()
                ? n.id.trim().replace(/\s+/g, "_")
                : `node_${nodes.length + 1}`;
            let id = baseId;
            let suffix = 2;
            while (usedIds.has(id)) {
              id = `${baseId}_${suffix++}`;
            }
            usedIds.add(id);
            const kind: AgentNodeKind = isAgentNodeKind(n.kind) ? n.kind : "causal_agent";
            const label =
              typeof n.label === "string" && n.label.trim() ? n.label.trim() : id;
            nodes.push({
              id,
              type: kind,
              position: { x: 0, y: 0 },
              data: {
                label,
                kind,
                instructions:
                  typeof n.instructions === "string" && n.instructions.trim()
                    ? n.instructions
                    : label,
                status: "idle",
              },
            });
          }

          const validIds = new Set(nodes.map((n) => n.id));
          const edgeSet = new Set<string>();
          const edges: AgentDagEdge[] = [];
          for (const e of parsed.edges) {
            if (typeof e.source !== "string" || typeof e.target !== "string") continue;
            if (!validIds.has(e.source) || !validIds.has(e.target)) continue;
            if (e.source === e.target) continue;
            const key = `${e.source}->${e.target}`;
            if (edgeSet.has(key)) continue;
            edgeSet.add(key);
            edges.push({
              id: `gen-${edges.length}`,
              source: e.source,
              target: e.target,
              label: typeof e.label === "string" ? e.label : undefined,
            });
          }

          return {
            id: "custom-dag",
            name: typeof parsed.name === "string" && parsed.name ? parsed.name : "Custom Agentic DAG",
            description:
              typeof parsed.description === "string" && parsed.description
                ? parsed.description
                : prompt,
            nodes: layoutDagNodes(nodes, edges),
            edges,
          };
        }
      }
    } catch {
      // Fall back to deterministic generator if LLM output is malformed or fails
    }
  }

  const nodes: AgentDagNode[] = [
    {
      id: "intake_trigger",
      type: "trigger",
      position: { x: 0, y: 0 },
      data: {
        label: "Goal & Feed Trigger",
        kind: "trigger",
        instructions: `Monitor signals for: ${prompt}`,
        status: "idle",
      },
    },
    {
      id: "first_order",
      type: "causal_agent",
      position: { x: 0, y: 0 },
      data: {
        label: "1st-Order Analyzer",
        kind: "causal_agent",
        instructions: `Extract direct impacts for: ${prompt}`,
        status: "idle",
      },
    },
    {
      id: "second_order",
      type: "causal_agent",
      position: { x: 0, y: 0 },
      data: {
        label: "2nd-Order Analyzer",
        kind: "causal_agent",
        instructions: `Evaluate secondary ripple effects for: ${prompt}`,
        status: "idle",
      },
    },
    {
      id: "final_output",
      type: "output",
      position: { x: 0, y: 0 },
      data: {
        label: "Actionable Summary",
        kind: "output",
        instructions: "Produce concise decision-ready output.",
        status: "idle",
      },
    },
  ];
  const edges: AgentDagEdge[] = [
    { id: "g1", source: "intake_trigger", target: "first_order", label: "signals" },
    { id: "g2", source: "first_order", target: "second_order", label: "1st-order" },
    { id: "g3", source: "second_order", target: "final_output", label: "2nd-order" },
  ];

  return {
    id: "custom-dag",
    name: "Generated Agentic DAG",
    description: prompt,
    nodes: layoutDagNodes(nodes, edges),
    edges,
  };
}
