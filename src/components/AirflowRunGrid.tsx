import { useRef, useState } from "react";
import type { NodeRunLog } from "../runtime/browserRunner";
import type { AgentDagNode } from "../types/dag";
import { formatUsd } from "../runtime/pricing";
import { diffRuns } from "../utils/runDiff";
import { computeRunAnalytics } from "../utils/runAnalytics";
import { Button } from "./ui/button";
import { buildRunHistoryBundle } from "../utils/runHistoryBundle";

import {
  loadRunHistory,
  saveRunRecord,
  type DagRunRecord,
} from "../utils/runHistory";

export { loadRunHistory, saveRunRecord, type DagRunRecord };

interface AirflowRunGridProps {
  dagId: string;
  nodes: AgentDagNode[];
  history: DagRunRecord[];
  onExportHistory?: (filename: string, payload: unknown) => void;
  onImportHistory?: (jsonText: string) => {
    ok: boolean;
    added?: number;
    skipped?: number;
    error?: string;
  };
}

export function AirflowRunGrid({
  dagId,
  nodes,
  history,
  onExportHistory,
  onImportHistory,
}: AirflowRunGridProps) {
  const dagRuns = history.filter((r) => r.dagId === dagId).slice(0, 12);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importNotice, setImportNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [baselineOverride, setBaselineOverride] = useState<string | null>(null);
  const activeRun = dagRuns.find((r) => r.runId === selectedRunId) ?? dagRuns[0] ?? null;
  const activeIndex = activeRun
    ? dagRuns.findIndex((r) => r.runId === activeRun.runId)
    : -1;
  const autoBaseline = activeIndex >= 0 ? dagRuns[activeIndex + 1] ?? null : null;
  const baselineRun =
    baselineOverride === "none"
      ? null
      : baselineOverride
        ? dagRuns.find((r) => r.runId === baselineOverride) ?? null
        : autoBaseline;
  const diff = activeRun && baselineRun ? diffRuns(baselineRun, activeRun) : null;
  const analytics = computeRunAnalytics(dagRuns);
  const activeRunTokens = activeRun
    ? activeRun.logs.reduce((sum, l) => sum + (l.tokens ?? 0), 0)
    : 0;
  const activeRunHasCost = activeRun
    ? activeRun.logs.some((l) => l.costUsd !== undefined)
    : false;
  const activeRunCost = activeRun
    ? activeRun.logs.reduce((sum, l) => sum + (l.costUsd ?? 0), 0)
    : 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4">
      <div className="lg:col-span-12 flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
        <span className="px-1.5 py-0.5 rounded-sm border border-slate-700 bg-slate-900 text-slate-300">
          {analytics.runCount} run{analytics.runCount === 1 ? "" : "s"}
        </span>
        <span
          title="Fraction of runs where every node succeeded"
          className="px-1.5 py-0.5 rounded-sm border border-slate-700 bg-slate-900 text-slate-300"
        >
          Run success {Math.round(analytics.runSuccessRate * 100)}%
        </span>
        <span
          title="Fraction of node executions that succeeded"
          className="px-1.5 py-0.5 rounded-sm border border-slate-700 bg-slate-900 text-slate-300"
        >
          Node success {Math.round(analytics.nodeSuccessRate * 100)}%
        </span>
        <span className="px-1.5 py-0.5 rounded-sm border border-slate-700 bg-slate-900 text-slate-300">
          Avg {analytics.avgDurationMs}ms
        </span>
        {analytics.avgTokensPerRun > 0 && (
          <span className="px-1.5 py-0.5 rounded-sm border border-slate-700 bg-slate-900 text-slate-300">
            Avg {analytics.avgTokensPerRun} tok/run
          </span>
        )}
        {analytics.avgCostUsd !== undefined && (
          <span className="px-1.5 py-0.5 rounded-sm border border-slate-700 bg-slate-900 text-slate-300">
            Avg {formatUsd(analytics.avgCostUsd)}/run
          </span>
        )}
        {analytics.retriedExecutions > 0 && (
          <span
            title={`${analytics.avgAttempts.toFixed(2)} attempts per node on average`}
            className="px-1.5 py-0.5 rounded-sm border border-amber-700 bg-amber-950/50 text-amber-300"
          >
            {analytics.retriedExecutions} retried execution
            {analytics.retriedExecutions === 1 ? "" : "s"}
          </span>
        )}
        {analytics.mostFailedNode && (
          <span className="px-1.5 py-0.5 rounded-sm border border-rose-700 bg-rose-950/50 text-rose-300">
            Most failed: {analytics.mostFailedNode.label} ({analytics.mostFailedNode.failures})
          </span>
        )}
        {analytics.slowestNode && analytics.slowestNode.avgDurationMs > 0 && (
          <span className="px-1.5 py-0.5 rounded-sm border border-slate-700 bg-slate-900 text-slate-300">
            Slowest: {analytics.slowestNode.label} (~{analytics.slowestNode.avgDurationMs}ms)
          </span>
        )}
      </div>

      {(onExportHistory || onImportHistory) && (
        <div className="lg:col-span-12 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-1.5">
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-500">
            <span>Portable run history (JSON bundle)</span>
            {importNotice && (
              <span
                role="status"
                className={importNotice.ok ? "text-lime-300" : "text-rose-300"}
              >
                {importNotice.text}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {onImportHistory && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      if (typeof reader.result !== "string") {
                        setImportNotice({ ok: false, text: "Import failed: file could not be read." });
                        return;
                      }
                      const result = onImportHistory(reader.result);
                      if (result.ok) {
                        setImportNotice({
                          ok: true,
                          text: `Imported ${result.added ?? 0} new run(s)${
                            result.skipped ? `, skipped ${result.skipped}` : ""
                          }.`,
                        });
                      } else {
                        setImportNotice({
                          ok: false,
                          text: result.error ?? "Import failed.",
                        });
                      }
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    };
                    reader.onerror = () => {
                      setImportNotice({
                        ok: false,
                        text: `Import failed: could not read "${file.name}".`,
                      });
                    };
                    reader.readAsText(file);
                  }}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  className="font-mono text-[10px]"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Import Runs .json
                </Button>
              </>
            )}
            {onExportHistory && (
              <Button
                variant="secondary"
                size="sm"
                className="font-mono text-[10px]"
                disabled={dagRuns.length === 0}
                onClick={() =>
                  onExportHistory(
                    `${dagId}.run-history.json`,
                    buildRunHistoryBundle(dagRuns)
                  )
                }
              >
                Export Runs .json
              </Button>
            )}
          </div>
        </div>
      )}

      {dagRuns.length === 0 ? (
        <p className="lg:col-span-12 text-slate-500">
          No recorded runs for this DAG yet. Click &ldquo;Run in Browser&rdquo; to populate the
          Airflow grid, or import a run-history bundle above.
        </p>
      ) : (
        <>
      <div className="lg:col-span-5 min-w-0 overflow-x-auto">
        <div className="text-[11px] text-slate-400 mb-2">
          Recent Runs (click a column to inspect)
        </div>
        <div className="space-y-1.5 min-w-max">
          {nodes.map((node) => (
            <div key={node.id} className="flex items-center gap-2 text-[11px]">
              <span className="w-24 sm:w-36 truncate font-mono text-slate-300" title={node.data.label}>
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

      <div className="lg:col-span-7 min-w-0 space-y-2">
        {activeRun && (
          <>
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between text-[11px] font-mono text-slate-400">
              <span>Run: {activeRun.timestamp}</span>
              <span className="break-words">
                Total: {activeRun.totalMs}ms
                {activeRunTokens > 0 ? ` · ${activeRunTokens} tokens` : ""}
                {activeRunHasCost ? ` · est. ${formatUsd(activeRunCost)}` : ""}
              </span>
            </div>
            {dagRuns.length > 1 && (
              <div className="rounded border border-slate-800 bg-slate-950/60 p-2 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                  <span>Diff vs baseline</span>
                  <select
                    aria-label="Comparison baseline run"
                    value={baselineOverride ?? baselineRun?.runId ?? "none"}
                    onChange={(e) => setBaselineOverride(e.target.value)}
                    className="max-w-full bg-slate-900 border border-slate-700 rounded-sm px-1.5 py-0.5 text-[10px] font-mono text-slate-200"
                  >
                    <option value="none">None</option>
                    {dagRuns
                      .filter((r) => r.runId !== activeRun.runId)
                      .map((r) => (
                        <option key={r.runId} value={r.runId}>
                          {r.timestamp}
                        </option>
                      ))}
                  </select>
                </div>
                {diff && (
                  <>
                    <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                      {diff.summary.improved > 0 && (
                        <span className="px-1.5 py-0.5 rounded-sm border border-lime-700 bg-lime-950/60 text-lime-300">
                          +{diff.summary.improved} improved
                        </span>
                      )}
                      {diff.summary.regressed > 0 && (
                        <span className="px-1.5 py-0.5 rounded-sm border border-rose-700 bg-rose-950/60 text-rose-300">
                          {diff.summary.regressed} regressed
                        </span>
                      )}
                      {diff.summary.changed > 0 && (
                        <span className="px-1.5 py-0.5 rounded-sm border border-amber-700 bg-amber-950/60 text-amber-300">
                          {diff.summary.changed} changed
                        </span>
                      )}
                      {diff.summary.added > 0 && (
                        <span className="px-1.5 py-0.5 rounded-sm border border-cyan-700 bg-cyan-950/60 text-cyan-300">
                          +{diff.summary.added} added
                        </span>
                      )}
                      {diff.summary.removed > 0 && (
                        <span className="px-1.5 py-0.5 rounded-sm border border-zinc-700 bg-zinc-900 text-zinc-400">
                          -{diff.summary.removed} removed
                        </span>
                      )}
                      <span className="px-1.5 py-0.5 rounded-sm border border-slate-700 bg-slate-900 text-slate-300">
                        Δ {diff.summary.durationDeltaMs >= 0 ? "+" : ""}
                        {diff.summary.durationDeltaMs}ms
                      </span>
                      {diff.summary.tokensDelta !== 0 && (
                        <span className="px-1.5 py-0.5 rounded-sm border border-slate-700 bg-slate-900 text-slate-300">
                          Δ {diff.summary.tokensDelta > 0 ? "+" : ""}
                          {diff.summary.tokensDelta} tok
                        </span>
                      )}
                      {diff.summary.costDeltaUsd !== undefined && (
                        <span className="px-1.5 py-0.5 rounded-sm border border-slate-700 bg-slate-900 text-slate-300">
                          Δ {diff.summary.costDeltaUsd >= 0 ? "+" : "-"}
                          {formatUsd(Math.abs(diff.summary.costDeltaUsd))}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
                      {diff.nodes.filter((n) => n.verdict !== "same").length === 0 ? (
                        <span className="text-slate-500">
                          All nodes match baseline status and output.
                        </span>
                      ) : (
                        diff.nodes
                          .filter((n) => n.verdict !== "same")
                          .map((n) => {
                            const color =
                              n.verdict === "improved"
                                ? "border-lime-700 bg-lime-950/50 text-lime-300"
                                : n.verdict === "regressed"
                                  ? "border-rose-700 bg-rose-950/50 text-rose-300"
                                  : n.verdict === "changed"
                                    ? "border-amber-700 bg-amber-950/50 text-amber-300"
                                    : "border-slate-700 bg-slate-900 text-slate-300";
                            return (
                              <span
                                key={n.nodeId}
                                title={`${n.label}: ${n.verdict}${
                                  n.statusChange
                                    ? ` (${n.statusChange.from} → ${n.statusChange.to})`
                                    : ""
                                }${
                                  n.outputChanged ? " · output changed" : ""
                                } · Δ ${n.durationDeltaMs ?? 0}ms`}
                                className={`px-1.5 py-0.5 rounded-sm border ${color}`}
                              >
                                {n.label}: {n.verdict}
                                {n.statusChange
                                  ? ` (${n.statusChange.from}→${n.statusChange.to})`
                                  : ""}
                                {n.durationDeltaMs
                                  ? ` · ${n.durationDeltaMs > 0 ? "+" : ""}${n.durationDeltaMs}ms`
                                  : ""}
                              </span>
                            );
                          })
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {activeRun.logs.map((log) => (
                <div
                  key={log.nodeId}
                  className="rounded border border-slate-800 bg-slate-950/70 p-2 text-[11px]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1 font-mono">
                    <span className="min-w-0 text-slate-200 font-semibold truncate">{log.label}</span>
                    <span
                      className={`${
                        log.status === "success" ? "text-emerald-400" : "text-rose-400"
                      }`}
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
        </>
      )}
    </div>
  );
}
