export type AgentNodeKind =
  | "trigger"
  | "data_fetch"
  | "peer_agentic_site"
  | "causal_agent"
  | "loop"
  | "gate"
  | "output";

export type NodeRunStatus = "idle" | "queued" | "running" | "success" | "failed";

export interface AgentDagNodeData {
  label: string;
  kind: AgentNodeKind;
  instructions?: string;
  peerManifestUrl?: string;
  dataUrl?: string;
  /** Gate nodes only pass downstream execution when explicitly approved. */
  gateApproved?: boolean;
  /** Loop nodes repeat their step up to this many times (clamped 1..5). */
  maxIterations?: number;
  /** Automatic retries on transient failures (clamped 0..3). */
  retries?: number;
  /** Sampling temperature override (clamped 0..2, defaults to 0.3). */
  temperature?: number;
  /** Max completion tokens override for the LLM call (clamped 1..32768). */
  maxTokens?: number;
  /** Per-node model identifier overriding the global BYOK model. */
  modelOverride?: string;
  status: NodeRunStatus;
  lastOutput?: string;
}

export interface AgentDagNode {
  id: string;
  type: AgentNodeKind;
  data: AgentDagNodeData;
  position: { x: number; y: number };
}

export interface AgentDagEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
}

export interface AgentDagSpec {
  id: string;
  name: string;
  description: string;
  nodes: AgentDagNode[];
  edges: AgentDagEdge[];
}
