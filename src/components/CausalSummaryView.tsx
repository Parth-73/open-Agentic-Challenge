import { useState } from "react";
import { Check, Copy } from "lucide-react";
import type { NodeRunLog } from "../runtime/browserRunner";
import { formatUsd } from "../runtime/pricing";

interface CausalSummaryViewProps {
  logs: NodeRunLog[];
  isRunning: boolean;
}

export function CausalSummaryView({ logs, isRunning }: CausalSummaryViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (logs.length === 0) {
    return (
      <div className="h-full min-h-[96px] flex items-center justify-center text-center px-3 text-zinc-500 text-xs">
        {isRunning
          ? "Executing agents in your browser..."
          : "Run the workflow to inspect stage-by-stage causal outputs and final recommendations."}
      </div>
    );
  }

  const succeeded = logs.filter((l) => l.status === "success").length;
  const totalMs = logs.reduce((sum, l) => sum + l.durationMs, 0);
  const totalTokens = logs.reduce((sum, l) => sum + (l.tokens ?? 0), 0);
  const hasCostEstimate = logs.some((l) => l.costUsd !== undefined);
  const totalCost = logs.reduce((sum, l) => sum + (l.costUsd ?? 0), 0);

  const handleCopy = (nodeId: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedId(nodeId);
    window.setTimeout(() => setCopiedId((prev) => (prev === nodeId ? null : prev)), 1500);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between text-[11px] font-mono text-zinc-400">
        <span>
          {succeeded}/{logs.length} stages succeeded
        </span>
        <span className="break-words">
          Total runtime: {totalMs}ms
          {totalTokens > 0 ? ` · ${totalTokens} tokens` : ""}
          {hasCostEstimate ? ` · est. ${formatUsd(totalCost)}` : ""}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        {logs.map((log, index) => (
          <div
            key={log.nodeId}
            className="rounded-sm border-2 border-zinc-700 bg-[#121215] p-3 flex flex-col gap-1.5 shadow-[2px_2px_0px_#09090b]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 text-[11px] font-semibold text-purple-400 truncate">
                Stage {index + 1} · {log.label}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  title={`${log.attempts ?? 1} attempt(s)${
                    log.tokens !== undefined ? ` · ${log.tokens} tokens` : ""
                  }${
                    log.promptTokens !== undefined || log.completionTokens !== undefined
                      ? ` (in ${log.promptTokens ?? 0} / out ${log.completionTokens ?? 0})`
                      : ""
                  }${log.costUsd !== undefined ? ` · est. ${formatUsd(log.costUsd)}` : ""}`}
                  className={`font-mono text-[10px] px-1.5 py-0.5 rounded-sm border ${
                    log.status === "success"
                      ? "border-lime-600 bg-lime-950 text-lime-300"
                      : "border-rose-600 bg-rose-950 text-rose-300"
                  }`}
                >
                  {log.durationMs}ms
                  {(log.attempts ?? 1) > 1 ? ` · ×${log.attempts}` : ""}
                  {log.tokens !== undefined ? ` · ${log.tokens} tok` : ""}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(log.nodeId, log.output)}
                  className="p-1 rounded-sm hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
                  title="Copy stage output"
                >
                  {copiedId === log.nodeId ? (
                    <Check className="w-3 h-3 text-lime-400" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
              </div>
            </div>
            <p className="text-xs text-zinc-300 leading-relaxed whitespace-pre-wrap">
              {log.output}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
