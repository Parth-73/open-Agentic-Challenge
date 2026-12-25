import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { AgentDagNodeData, NodeRunStatus } from "../types/dag";

const STATUS_STYLES: Record<NodeRunStatus, string> = {
  idle: "bg-slate-800 text-slate-300 border-slate-700",
  queued: "bg-amber-950/70 text-amber-300 border-amber-700",
  running: "bg-sky-950/80 text-sky-300 border-sky-500 animate-pulse",
  success: "bg-emerald-950/80 text-emerald-300 border-emerald-600",
  failed: "bg-rose-950/80 text-rose-300 border-rose-600",
};

const KIND_BADGE: Record<string, string> = {
  trigger: "TRIGGER",
  data_fetch: "MCP / DATA",
  peer_agentic_site: "PEER SITE",
  causal_agent: "AGENT",
  loop: "LOOP",
  gate: "GATE",
  output: "OUTPUT",
};

export function AgentNodeCard({ data }: NodeProps) {
  const nodeData = data as unknown as AgentDagNodeData;

  return (
    <div className="w-60 rounded-lg border border-slate-700 bg-slate-900/95 shadow-lg text-left">
      <Handle type="target" position={Position.Left} className="!bg-indigo-400 !w-2.5 !h-2.5" />
      <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between gap-2">
        <span className="text-[10px] font-mono uppercase tracking-wider text-indigo-400">
          {KIND_BADGE[nodeData.kind] ?? nodeData.kind}
        </span>
        <span
          className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${STATUS_STYLES[nodeData.status]}`}
        >
          {nodeData.status}
        </span>
      </div>
      <div className="p-3 space-y-1">
        <div className="text-xs font-semibold text-slate-100 truncate">{nodeData.label}</div>
        {nodeData.instructions && (
          <p className="text-[11px] text-slate-400 line-clamp-2">{nodeData.instructions}</p>
        )}
        {nodeData.peerManifestUrl && (
          <p className="text-[10px] font-mono text-cyan-400 truncate">
            {nodeData.peerManifestUrl}
          </p>
        )}
      </div>
      <Handle type="source" position={Position.Right} className="!bg-indigo-400 !w-2.5 !h-2.5" />
    </div>
  );
}
