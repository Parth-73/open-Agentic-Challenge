import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { AgentDagNodeData, NodeRunStatus } from "../types/dag";

const STATUS_DOT: Record<NodeRunStatus, string> = {
  idle: "bg-slate-500",
  queued: "bg-amber-400",
  running: "bg-sky-400 animate-ping",
  success: "bg-emerald-400",
  failed: "bg-rose-400",
};

const KIND_ACCENT: Record<string, string> = {
  trigger: "border-l-amber-400",
  data_fetch: "border-l-cyan-400",
  peer_agentic_site: "border-l-teal-400",
  causal_agent: "border-l-sky-400",
  loop: "border-l-violet-400",
  gate: "border-l-orange-400",
  output: "border-l-emerald-400",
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
  const accent = KIND_ACCENT[nodeData.kind] ?? "border-l-sky-400";

  return (
    <div
      className={`w-60 rounded-lg border border-l-4 ${accent} bg-[#111722] shadow-lg text-left transition-colors ${
        selected ? "border-sky-400 ring-1 ring-sky-400/40" : "border-slate-800"
      }`}
    >
      <Handle type="target" position={Position.Left} className="!bg-sky-400 !w-2.5 !h-2.5" />
      <div className="px-3 py-2 border-b border-slate-800/80 flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-slate-400">
          {KIND_LABEL[nodeData.kind] ?? nodeData.kind}
        </span>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-300">
          <span className={`w-2 h-2 rounded-full ${STATUS_DOT[nodeData.status]}`} />
          {nodeData.status}
        </span>
      </div>
      <div className="p-3 space-y-1">
        <div className="text-xs font-semibold text-slate-100 truncate">{nodeData.label}</div>
        {nodeData.instructions && (
          <p className="text-[11px] text-slate-400 line-clamp-2 leading-snug">
            {nodeData.instructions}
          </p>
        )}
        {nodeData.peerManifestUrl && (
          <p className="text-[10px] font-mono text-teal-400 truncate">
            {nodeData.peerManifestUrl}
          </p>
        )}
      </div>
      <Handle type="source" position={Position.Right} className="!bg-sky-400 !w-2.5 !h-2.5" />
    </div>
  );
}
