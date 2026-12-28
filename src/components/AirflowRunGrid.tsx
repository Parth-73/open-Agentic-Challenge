import { useState } from "react";
import type { NodeRunLog } from "../runtime/browserRunner";
import type { AgentDagNode } from "../types/dag";
import { formatUsd } from "../runtime/pricing";

export interface DagRunRecord {
  runId: string;
  dagId: string;
  timestamp: string;
  totalMs: number;
  logs: NodeRunLog[];
}

const HISTORY_KEY = "open_agentic_dag_run_history_v1";

export function loadRunHistory(): DagRunRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is DagRunRecord =>
        typeof entry === "object" &&
        entry !== null &&
        typeof (entry as DagRunRecord).runId === "string" &&
        typeof (entry as DagRunRecord).dagId === "string" &&
        Array.isArray((entry as DagRunRecord).logs)
    );
  } catch {
    return [];
  }
}

export function saveRunRecord(record: DagRunRecord): DagRunRecord[] {
  const prev = loadRunHistory();
  const next = [record, ...prev].slice(0, 20);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota / private-mode errors; keep in-memory history.
  }
  return next;
}

interface AirflowRunGridProps {
  dagId: string;
  nodes: AgentDagNode[];
  history: DagRunRecord[];
}

export function AirflowRunGrid({ dagId, nodes, history }: AirflowRunGridProps) {
  const dagRuns = history.filter((r) => r.dagId === dagId).slice(0, 12);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const activeRun = dagRuns.find((r) => r.runId === selectedRunId) ?? dagRuns[0] ?? null;
  const activeRunTokens = activeRun
    ? activeRun.logs.reduce((sum, l) => sum + (l.tokens ?? 0), 0)
    : 0;
  const activeRunHasCost = activeRun
    ? activeRun.logs.some((l) => l.costUsd !== undefined)
    : false;
  const activeRunCost = activeRun
    ? activeRun.logs.reduce((sum, l) => sum + (l.costUsd ?? 0), 0)
    : 0;

  if (dagRuns.length === 0) {
    return (
      <p className="text-slate-500">
        No recorded runs for this DAG yet. Click &ldquo;Run in Browser&rdquo; to populate the
        Airflow grid.
      </p>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <div className="lg:col-span-5 overflow-x-auto">
        <div className="text-[11px] text-slate-400 mb-2">
          Recent Runs (click a column to inspect)
        </div>
        <div className="space-y-1.5">
          {nodes.map((node) => (
            <div key={node.id} className="flex items-center gap-2 text-[11px]">
              <span className="w-36 truncate font-mono text-slate-300" title={node.data.label}>
                {node.data.label}
              </span>
              <div className="flex items-center gap-1">
                {dagRuns.map((run) => {
                  const log = run.logs.find((l) => l.nodeId === node.id);
                  const color =
                    log?.status === "success"
                      ? "bg-emerald-500"
                      : log?.status === "failed"
                        ? "bg-rose-500"
                        : "bg-slate-700";
                  const isSelected = activeRun?.runId === run.runId;
                  return (
                    <button
                      key={run.runId}
                      type="button"
                      onClick={() => setSelectedRunId(run.runId)}
                      title={`${run.timestamp} · ${log?.status ?? "skipped"} (${log?.durationMs ?? 0}ms${
                        log?.attempts && log.attempts > 1 ? `, ${log.attempts} attempts` : ""
                      }${log?.tokens !== undefined ? `, ${log.tokens} tokens` : ""}${
                        log?.costUsd !== undefined ? `, est. ${formatUsd(log.costUsd)}` : ""
                      })`}
                      className={`w-3.5 h-3.5 rounded-sm ${color} ${
                        isSelected ? "ring-2 ring-indigo-400" : "opacity-85 hover:opacity-100"
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="lg:col-span-7 space-y-2">
        {activeRun && (
          <>
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
              <span>Run: {activeRun.timestamp}</span>
              <span>
                Total: {activeRun.totalMs}ms
                {activeRunTokens > 0 ? ` · ${activeRunTokens} tokens` : ""}
                {activeRunHasCost ? ` · est. ${formatUsd(activeRunCost)}` : ""}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {activeRun.logs.map((log) => (
                <div
                  key={log.nodeId}
                  className="rounded border border-slate-800 bg-slate-950/70 p-2 text-[11px]"
                >
                  <div className="flex items-center justify-between font-mono">
                    <span className="text-slate-200 font-semibold truncate">{log.label}</span>
                    <span
                      className={
                        log.status === "success" ? "text-emerald-400" : "text-rose-400"
                      }
                    >
                      {log.durationMs}ms
                      {log.tokens !== undefined ? ` · ${log.tokens} tok` : ""}
                      {log.costUsd !== undefined ? ` · ${formatUsd(log.costUsd)}` : ""}
                    </span>
                  </div>
                  <p className="text-slate-400 mt-1 line-clamp-3 whitespace-pre-wrap">
                    {log.output}
                  </p>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
