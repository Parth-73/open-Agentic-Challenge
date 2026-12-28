import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { AgentDagNodeData, NodeRunStatus } from "../types/dag";

const STATUS_DOT: Record<NodeRunStatus, string> = {
  idle: "bg-zinc-400",
  queued: "bg-purple-300",
  running: "bg-fuchsia-300 animate-ping",
  success: "bg-lime-300",
  failed: "bg-rose-300",
};

const KIND_HEADER: Record<string, { bg: string; label: string }> = {
  trigger: { bg: "bg-[#365314] border-b border-lime-600/60 text-lime-200", label: "Trigger" },
  data_fetch: { bg: "bg-[#164e63] border-b border-cyan-600/60 text-cyan-200", label: "Data Fetch" },
  peer_agentic_site: {
    bg: "bg-[#831843] border-b border-fuchsia-600/60 text-fuchsia-200",
    label: "Peer Agentic Site",
  },
  causal_agent: {
    bg: "bg-[#4c1d95] border-b border-purple-500/60 text-purple-200",
    label: "Causal Agent",
  },
  loop: { bg: "bg-[#3b0764] border-b border-purple-500/60 text-purple-200", label: "Loop" },
  gate: {
    bg: "bg-[#881337] border-b border-rose-500/60 text-rose-200",
    label: "Approval Gate",
  },
  output: {
    bg: "bg-[#064e3b] border-b border-emerald-500/60 text-emerald-200",
    label: "Output",
  },
};

export function AgentNodeCard({ data, selected }: NodeProps) {
  const nodeData = data as unknown as AgentDagNodeData;
  const header = KIND_HEADER[nodeData.kind] ?? KIND_HEADER.causal_agent;

  return (
    <div
      className={`w-60 rounded-sm border-2 bg-[#1f1f24] shadow-[3px_3px_0px_#09090b] text-left transition-colors ${
        selected ? "border-lime-400 ring-2 ring-lime-400/30" : "border-zinc-700"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!bg-lime-400 !border-zinc-900 !border-2 !w-3 !h-3"
      />
      <div className={`px-3 py-1.5 flex items-center justify-between gap-2 ${header.bg}`}>
        <span className="text-[11px] font-bold tracking-wide">{header.label}</span>
        <span className="inline-flex items-center gap-1.5 text-[10px] font-mono">
          <span className={`w-2 h-2 rounded-full ${STATUS_DOT[nodeData.status]}`} />
          {nodeData.status}
        </span>
      </div>
      <div className="p-3 space-y-1.5">
        <div className="text-xs font-bold text-zinc-100 truncate">{nodeData.label}</div>
        {nodeData.instructions && (
          <p className="text-[11px] text-zinc-400 line-clamp-2 leading-snug">
            {nodeData.instructions}
          </p>
        )}
        {nodeData.peerManifestUrl && (
          <p className="text-[10px] font-mono text-fuchsia-300 truncate">
            {nodeData.peerManifestUrl}
          </p>
        )}
        {nodeData.dataUrl && (
          <p className="text-[10px] font-mono text-cyan-300 truncate">{nodeData.dataUrl}</p>
        )}
        {nodeData.kind === "gate" && (
          <span
            className={`inline-block text-[10px] font-mono px-1.5 py-0.5 rounded-sm border ${
              nodeData.gateApproved === true
                ? "border-lime-500/60 bg-lime-950/50 text-lime-300"
                : "border-rose-500/60 bg-rose-950/50 text-rose-300"
            }`}
          >
            {nodeData.gateApproved === true ? "approved" : "blocked"}
          </span>
        )}
        {nodeData.kind === "loop" && (
          <span className="inline-block text-[10px] font-mono px-1.5 py-0.5 rounded-sm border border-purple-500/60 bg-purple-950/50 text-purple-300">
            max {nodeData.maxIterations ?? 2} iterations
          </span>
        )}
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="!bg-fuchsia-400 !border-zinc-900 !border-2 !w-3 !h-3"
      />
    </div>
  );
}
