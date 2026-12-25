import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { AgentDagNodeData, NodeRunStatus } from "../types/dag";

const STATUS_DOT: Record<NodeRunStatus, string> = {
  idle: "bg-zinc-500",
  queued: "bg-purple-400",
  running: "bg-fuchsia-400 animate-ping",
  success: "bg-lime-400",
  failed: "bg-rose-500",
};

const KIND_ACCENT: Record<string, string> = {
  trigger: "border-l-lime-400",
  data_fetch: "border-l-fuchsia-400",
  peer_agentic_site: "border-l-fuchsia-500",
  causal_agent: "border-l-purple-500",
  loop: "border-l-purple-400",
  gate: "border-l-rose-500",
  output: "border-l-lime-500",
};

const KIND_LABEL: Record<string, string> = {
  trigger: "Trigger",
  data_fetch: "Data Fetch",
  peer_agentic_site: "Peer Agentic Site",
  causal_agent: "Causal Agent",
  loop: "Loop",
  gate: "Approval Gate",
  output: "Output",
};

export function AgentNodeCard({ data, selected }: NodeProps) {
  const nodeData = data as unknown as AgentDagNodeData;
  const accent = KIND_ACCENT[nodeData.kind] ?? "border-l-purple-500";

  return (
    <div
      className={`w-60 rounded-sm border-2 border-l-4 ${accent} bg-[#1A1A1E] shadow-[3px_3px_0px_#09090b] text-left transition-colors ${
        selected ? "border-lime-400 ring-2 ring-lime-400/40" : "border-zinc-700"
      }`}
    >
      <Handle type="target" position={Position.Left} className="!bg-lime-400 !w-2.5 !h-2.5" />
      <div className="px-3 py-2 border-b border-zinc-700 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-zinc-300">
          {KIND_LABEL[nodeData.kind] ?? nodeData.kind}
        </span>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-zinc-300">
          <span className={`w-2 h-2 rounded-full ${STATUS_DOT[nodeData.status]}`} />
          {nodeData.status}
        </span>
      </div>
      <div className="p-3 space-y-1">
        <div className="text-xs font-bold text-zinc-100 truncate">{nodeData.label}</div>
        {nodeData.instructions && (
          <p className="text-[11px] text-zinc-400 line-clamp-2 leading-snug">
            {nodeData.instructions}
          </p>
        )}
        {nodeData.peerManifestUrl && (
          <p className="text-[10px] font-mono text-fuchsia-400 truncate">
            {nodeData.peerManifestUrl}
          </p>
        )}
      </div>
      <Handle type="source" position={Position.Right} className="!bg-fuchsia-400 !w-2.5 !h-2.5" />
    </div>
  );
}
