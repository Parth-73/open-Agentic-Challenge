import type { NodeRunLog } from "../runtime/browserRunner";

interface CausalSummaryViewProps {
  logs: NodeRunLog[];
  isRunning: boolean;
}

export function CausalSummaryView({ logs, isRunning }: CausalSummaryViewProps) {
  if (logs.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-slate-500 text-xs">
        {isRunning
          ? "Executing agents in your browser..."
          : "Run the workflow to inspect stage-by-stage causal outputs and final recommendations."}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
      {logs.map((log, index) => (
        <div
          key={log.nodeId}
          className="rounded-lg border border-slate-800 bg-[#0B0F14] p-3 flex flex-col gap-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-sky-400">
              Stage {index + 1} · {log.label}
            </span>
            <span
              className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                log.status === "success"
                  ? "bg-emerald-950/70 text-emerald-300"
                  : "bg-rose-950/70 text-rose-300"
              }`}
            >
              {log.durationMs}ms
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
            {log.output}
          </p>
        </div>
      ))}
    </div>
  );
}
