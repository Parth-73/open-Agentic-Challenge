import type { AgentDagEdge, AgentDagNode, AgentDagSpec, NodeRunStatus } from "../types/dag";
import { callByokChat, type ByokConfig } from "./byok";
import { layoutDagNodes } from "../utils/layoutDag";

export interface NodeRunLog {
  nodeId: string;
  label: string;
  status: NodeRunStatus;
  durationMs: number;
  output: string;
}

/**
 * Topologically orders DAG nodes so upstream outputs flow into downstream nodes.
 */
function topologicalOrder(nodes: AgentDagNode[], edges: AgentDagEdge[]): AgentDagNode[] {
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  const byId = new Map(nodes.map((n) => [n.id, n]));

  for (const n of nodes) {
    inDegree.set(n.id, 0);
    adj.set(n.id, []);
  }
  for (const e of edges) {
    if (byId.has(e.source) && byId.has(e.target)) {
      adj.get(e.source)!.push(e.target);
      inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
    }
  }

  const queue = nodes.filter((n) => (inDegree.get(n.id) ?? 0) === 0).map((n) => n.id);
  const ordered: AgentDagNode[] = [];

  while (queue.length > 0) {
    const id = queue.shift()!;
    const node = byId.get(id);
    if (node) ordered.push(node);

    for (const next of adj.get(id) ?? []) {
      const deg = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, deg);
      if (deg === 0) queue.push(next);
    }
  }

  // Append any remaining nodes if a cycle exists
  for (const n of nodes) {
    if (!ordered.some((o) => o.id === n.id)) ordered.push(n);
  }
  return ordered;
}

/**
 * Executes an AgentDagSpec directly in the browser using BYOK or Demo mode.
 */
export async function executeDagInBrowser(
  dag: AgentDagSpec,
  userInput: string,
  byok: ByokConfig,
  onNodeStatus: (nodeId: string, status: NodeRunStatus, output?: string) => void
): Promise<NodeRunLog[]> {
  const ordered = topologicalOrder(dag.nodes, dag.edges);
  const outputs = new Map<string, string>();
  const logs: NodeRunLog[] = [];

  for (const node of ordered) {
    onNodeStatus(node.id, "queued");
  }

  for (const node of ordered) {
    const start = performance.now();
    onNodeStatus(node.id, "running");

    const parentOutputs = dag.edges
      .filter((e) => e.target === node.id)
      .map((e) => `${e.source}: ${outputs.get(e.source) ?? ""}`)
      .filter(Boolean)
      .join("\n\n");

    const combinedPrompt = [
      `Goal/Input: ${userInput || dag.description}`,
      parentOutputs ? `Upstream Context:\n${parentOutputs}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    try {
      let result = "";
      if (node.data.kind === "data_fetch" && node.data.dataUrl) {
        try {
          const dataRes = await fetch(node.data.dataUrl);
          if (dataRes.ok) {
            const rawText = await dataRes.text();
            result += `[Live Data from ${node.data.dataUrl}]:\n${rawText.slice(0, 1500)}\n\n`;
          } else {
            result += `[Data Fetch HTTP ${dataRes.status} from ${node.data.dataUrl}] `;
          }
        } catch {
          result += `[Data Fetch blocked/failed for ${node.data.dataUrl}] `;
        }
      }

      if (node.data.kind === "peer_agentic_site" && node.data.peerManifestUrl) {
        try {
          const res = await fetch(node.data.peerManifestUrl);
          if (res.ok) {
            const manifest = await res.json();
            result = `Discovered peer site "${manifest.site_name ?? "unknown"}" (${(manifest.networks ?? []).length} network(s)). `;
          }
        } catch {
          result = `Peer manifest fetch skipped/blocked by CORS (${node.data.peerManifestUrl}). `;
        }
      }

      const llmOut = await callByokChat(
        byok,
        node.data.instructions ?? node.data.label,
        result ? `${combinedPrompt}\n\nFetched Live Payload:\n${result}` : combinedPrompt
      );
      result += llmOut;

      const durationMs = Math.round(performance.now() - start);
      outputs.set(node.id, result);
      onNodeStatus(node.id, "success", result);
      logs.push({
        nodeId: node.id,
        label: node.data.label,
        status: "success",
        durationMs,
        output: result,
      });
    } catch (err) {
      const durationMs = Math.round(performance.now() - start);
      const msg = err instanceof Error ? err.message : String(err);
      onNodeStatus(node.id, "failed", msg);
      logs.push({
        nodeId: node.id,
        label: node.data.label,
        status: "failed",
        durationMs,
        output: msg,
      });
      break;
    }
  }

  return logs;
}

/**
 * Generates a typed DAG from a natural-language goal (using BYOK if configured,
 * or a fast deterministic multi-stage causal DAG builder in Demo mode).
 */
export async function generateDagFromPrompt(
  prompt: string,
  byok: ByokConfig
): Promise<AgentDagSpec> {
  if (byok.provider !== "demo") {
    try {
      const raw = await callByokChat(
        byok,
        `You are a DAG architect. Return ONLY valid JSON with shape:
{"name":"string","description":"string","nodes":[{"id":"snake_case","kind":"trigger|data_fetch|peer_agentic_site|causal_agent|loop|gate|output","label":"string","instructions":"string"}],"edges":[{"source":"id","target":"id","label":"string"}]}`,
        prompt
      );
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as {
          name?: string;
          description?: string;
          nodes?: Array<{ id: string; kind: AgentDagNode["type"]; label: string; instructions?: string }>;
          edges?: Array<{ source: string; target: string; label?: string }>;
        };
        if (parsed.nodes?.length && parsed.edges) {
          const nodes: AgentDagNode[] = parsed.nodes.map((n) => ({
            id: n.id,
            type: n.kind ?? "causal_agent",
            position: { x: 0, y: 0 },
            data: {
              label: n.label,
              kind: n.kind ?? "causal_agent",
              instructions: n.instructions ?? n.label,
              status: "idle",
            },
          }));
          const edges: AgentDagEdge[] = parsed.edges.map((e, idx) => ({
            id: `gen-${idx}`,
            source: e.source,
            target: e.target,
            label: e.label,
          }));
          return {
            id: "custom-dag",
            name: parsed.name ?? "Custom Agentic DAG",
            description: parsed.description ?? prompt,
            nodes: layoutDagNodes(nodes, edges),
            edges,
          };
        }
      }
    } catch {
      // Fall back to deterministic generator if LLM output is malformed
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
