import { useRef, useState } from "react";
import { ChevronDown, ChevronUp, GripHorizontal } from "lucide-react";
import { CausalSummaryView } from "./CausalSummaryView";
import { AirflowRunGrid, type DagRunRecord } from "./AirflowRunGrid";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import type {
  CompiledNetworkJson,
  CompiledNetworkManifest,
  SpecValidationResult,
} from "../compiler/specCompiler";
import type { NodeRunLog } from "../runtime/browserRunner";
import type { AgentDagNode } from "../types/dag";
import { buildRunReport, formatRunReportMarkdown } from "../utils/runReport";
import type { DagDiagnostics } from "../compiler/diagnostics";

interface BottomDockProps {
  dagId: string;
  dagName: string;
  model?: string;
  runInput?: string;
  nodes: AgentDagNode[];
  logs: NodeRunLog[];
  runHistory: DagRunRecord[];
  isRunning: boolean;
  validation: SpecValidationResult;
  diagnostics: DagDiagnostics;
  compiled: { manifest: CompiledNetworkManifest; network: CompiledNetworkJson };
  activeTab: "runs" | "grid" | "spec" | "diagnostics";
  onTabChange: (tab: "runs" | "grid" | "spec" | "diagnostics") => void;
  onDownloadJson: (filename: string, payload: unknown) => void;
  onDownloadText: (filename: string, content: string, mime: string) => void;
  onDownloadHtml: () => void;
  onImportRunHistory: (jsonText: string) => {
    ok: boolean;
    added?: number;
    skipped?: number;
    error?: string;
  };
  onSelectNode?: (nodeId: string | null) => void;
}

export function BottomDock({
  dagId,
  dagName,
  model,
  runInput,
  nodes,
  logs,
  runHistory,
  isRunning,
  validation,
  diagnostics,
  compiled,
  activeTab,
  onTabChange,
  onDownloadJson,
  onDownloadText,
  onDownloadHtml,
  onImportRunHistory,
  onSelectNode,
}: BottomDockProps) {
  const [heightPx, setHeightPx] = useState(224);
  const [collapsed, setCollapsed] = useState(
    () => typeof window !== "undefined" && window.innerHeight < 600
  );
  const dragStartY = useRef<number | null>(null);
  const dragStartH = useRef<number>(224);

  const handleResizeStart = (e: React.PointerEvent) => {
    e.preventDefault();
    dragStartY.current = e.clientY;
    dragStartH.current = heightPx;

    const onMove = (ev: PointerEvent) => {
      if (dragStartY.current === null) return;
      const delta = dragStartY.current - ev.clientY;
      const maxHeight =
        typeof window !== "undefined"
          ? Math.max(180, Math.min(480, Math.round(window.innerHeight * 0.6)))
          : 480;
      setHeightPx(Math.max(120, Math.min(maxHeight, dragStartH.current + delta)));
    };
    const onUp = () => {
      dragStartY.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const selectTab = (tab: typeof activeTab) => {
    onTabChange(tab);
    setCollapsed(false);
  };

  return (
    <div
      style={collapsed ? undefined : { height: `min(${heightPx}px, 45dvh)` }}
      className="border-t-2 border-zinc-700 bg-[#18181b] flex flex-col shrink-0 min-h-0"
    >
      {/* Draggable resize handle (pointer events support touch and mouse) */}
      {!collapsed && (
        <div
          onPointerDown={handleResizeStart}
          className="h-3 sm:h-2 bg-[#121215] hover:bg-purple-600/50 cursor-row-resize flex items-center justify-center border-b border-zinc-800 transition-colors touch-none select-none"
          title="Drag to resize panel"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize bottom panel"
        >
          <GripHorizontal className="w-4 h-3 text-zinc-500" />
        </div>
      )}

      <div className="px-2.5 sm:px-4 py-1.5 border-b border-zinc-700 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 sm:gap-5 text-[11px] sm:text-xs overflow-x-auto min-w-0 flex-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button
            type="button"
            onClick={() => selectTab("runs")}
            className={`shrink-0 whitespace-nowrap font-semibold cursor-pointer transition-colors ${
              activeTab === "runs" ? "text-lime-400" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Causal &amp; Output View ({logs.length})
          </button>
          <button
            type="button"
            onClick={() => selectTab("grid")}
            className={`shrink-0 whitespace-nowrap font-semibold cursor-pointer transition-colors ${
              activeTab === "grid" ? "text-fuchsia-400" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Airflow Run Grid
          </button>
          <button
            type="button"
            onClick={() => selectTab("spec")}
            className={`shrink-0 whitespace-nowrap font-semibold cursor-pointer transition-colors ${
              activeTab === "spec" ? "text-purple-400" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Open Agentic Spec (.json)
          </button>
          <button
            type="button"
            onClick={() => selectTab("diagnostics")}
            className={`shrink-0 whitespace-nowrap font-semibold cursor-pointer transition-colors ${
              activeTab === "diagnostics"
                ? "text-amber-300"
                : diagnostics.errors + diagnostics.warnings > 0
                  ? "text-amber-400/80 hover:text-amber-200"
                  : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Diagnostics
            {diagnostics.errors + diagnostics.warnings > 0
              ? ` (${diagnostics.errors + diagnostics.warnings})`
              : ""}
          </button>
        </div>

        <Button
          variant="ghost"
          size="sm"
          className="shrink-0 px-2"
          onClick={() => setCollapsed((value) => !value)}
          title={collapsed ? "Expand panel" : "Collapse panel"}
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Expand bottom panel" : "Collapse bottom panel"}
        >
          {collapsed ? (
            <ChevronUp className="w-3.5 h-3.5" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" />
          )}
        </Button>
      </div>

      {!collapsed && (
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-2.5 sm:p-3.5 text-xs">
        {activeTab === "runs" ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-mono text-zinc-500">
                Export the latest run for audits or bug reports
              </span>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  className="font-mono"
                  disabled={logs.length === 0}
                  onClick={() => {
                    const report = buildRunReport({
                      dagId,
                      dagName,
                      nodes,
                      logs,
                      model,
                      runInput,
                    });
                    onDownloadJson(`${dagId}.run-report.json`, report);
                  }}
                >
                  Run Report .json
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="font-mono"
                  disabled={logs.length === 0}
                  onClick={() => {
                    const report = buildRunReport({
                      dagId,
                      dagName,
                      nodes,
                      logs,
                      model,
                      runInput,
                    });
                    onDownloadText(
                      `${dagId}.run-report.md`,
                      formatRunReportMarkdown(report),
                      "text/markdown"
                    );
                  }}
                >
                  Run Report .md
                </Button>
              </div>
            </div>
            <CausalSummaryView logs={logs} isRunning={isRunning} />
          </div>
        ) : activeTab === "grid" ? (
          <AirflowRunGrid
            dagId={dagId}
            nodes={nodes}
            history={runHistory}
            onExportHistory={onDownloadJson}
            onImportHistory={onImportRunHistory}
          />
        ) : activeTab === "spec" ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={validation.valid ? "success" : "destructive"}>
                  {validation.valid ? "Spec Valid" : `Invalid (${validation.errors.length})`}
                </Badge>
                {validation.errors.map((err, i) => (
                  <span key={i} className="text-rose-400 text-[11px]">
                    {err}
                  </span>
                ))}
                {validation.warnings.map((warn, i) => (
                  <span key={i} className="text-fuchsia-400 text-[11px]">
                    {warn}
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  className="font-mono"
                  onClick={() => onDownloadJson("agent-manifest.json", compiled.manifest)}
                >
                  Download agent-manifest.json
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="font-mono"
                  onClick={() => onDownloadJson(`${dagId}.network.json`, compiled.network)}
                >
                  Download {dagId}.network.json
                </Button>
                <Button
                  variant="default"
                  size="sm"
                  className="font-mono"
                  onClick={onDownloadHtml}
                >
                  Export index.html
                </Button>
              </div>
            </div>
            <pre className="font-mono text-[11px] text-zinc-300 whitespace-pre-wrap break-words overflow-x-auto">
              {JSON.stringify(compiled, null, 2)}
            </pre>
          </div>
        ) : (
          <div className="space-y-3 font-mono text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="px-1.5 py-0.5 rounded-sm border border-slate-700 bg-slate-900 text-slate-300">
                {diagnostics.summary.nodeCount} nodes
              </span>
              <span className="px-1.5 py-0.5 rounded-sm border border-slate-700 bg-slate-900 text-slate-300">
                {diagnostics.summary.edgeCount} edges
              </span>
              <span className="px-1.5 py-0.5 rounded-sm border border-slate-700 bg-slate-900 text-slate-300">
                {diagnostics.summary.rootCount} root{diagnostics.summary.rootCount === 1 ? "" : "s"}
              </span>
              <span className="px-1.5 py-0.5 rounded-sm border border-slate-700 bg-slate-900 text-slate-300">
                {diagnostics.summary.sinkCount} sink{diagnostics.summary.sinkCount === 1 ? "" : "s"}
              </span>
              <span className="px-1.5 py-0.5 rounded-sm border border-slate-700 bg-slate-900 text-slate-300">
                max depth {diagnostics.summary.maxDepth}
              </span>
              <span
                title="Worst-case LLM calls with loop iterations and retries, excluding subtrees blocked by unapproved gates"
                className="px-1.5 py-0.5 rounded-sm border border-cyan-700 bg-cyan-950/50 text-cyan-300"
              >
                ≤ {diagnostics.summary.estimatedLlmCalls} LLM calls
              </span>
              {diagnostics.errors > 0 && (
                <span className="px-1.5 py-0.5 rounded-sm border border-rose-700 bg-rose-950/60 text-rose-300">
                  {diagnostics.errors} error{diagnostics.errors === 1 ? "" : "s"}
                </span>
              )}
              {diagnostics.warnings > 0 && (
                <span className="px-1.5 py-0.5 rounded-sm border border-amber-700 bg-amber-950/60 text-amber-300">
                  {diagnostics.warnings} warning{diagnostics.warnings === 1 ? "" : "s"}
                </span>
              )}
              {diagnostics.infos > 0 && (
                <span className="px-1.5 py-0.5 rounded-sm border border-slate-700 bg-slate-900 text-slate-400">
                  {diagnostics.infos} info
                </span>
              )}
            </div>

            {diagnostics.summary.criticalPath.length >= 2 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-zinc-500">Critical path:</span>
                {diagnostics.summary.criticalPath.map((id, index) => (
                  <span key={id} className="flex items-center gap-1">
                    {index > 0 && <span className="text-zinc-600">→</span>}
                    <button
                      type="button"
                      onClick={() => onSelectNode?.(id)}
                      className="px-1.5 py-0.5 rounded-sm border border-fuchsia-700 bg-fuchsia-950/50 text-fuchsia-200 hover:border-fuchsia-400 cursor-pointer"
                    >
                      {nodes.find((n) => n.id === id)?.data.label ?? id}
                    </button>
                  </span>
                ))}
              </div>
            )}

            {diagnostics.diagnostics.length === 0 ? (
              <p className="text-lime-300">
                No structural issues found. This DAG is ready to run.
              </p>
            ) : (
              <div className="space-y-1.5">
                {diagnostics.diagnostics.map((diag, index) => {
                  const severityStyle =
                    diag.severity === "error"
                      ? "border-rose-700 bg-rose-950/40 text-rose-200"
                      : diag.severity === "warning"
                        ? "border-amber-700 bg-amber-950/40 text-amber-200"
                        : "border-slate-700 bg-slate-900/70 text-slate-300";
                  const badgeText =
                    diag.severity === "error"
                      ? "ERROR"
                      : diag.severity === "warning"
                        ? "WARN"
                        : "INFO";
                  return (
                    <div
                      key={`${diag.code}-${index}`}
                      className={`rounded-sm border px-2 py-1.5 flex flex-wrap items-start justify-between gap-2 ${severityStyle}`}
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        <span className="shrink-0 text-[9px] font-bold tracking-wider opacity-80">
                          {badgeText}
                        </span>
                        <span className="break-words">{diag.message}</span>
                      </div>
                      {diag.nodeIds && diag.nodeIds.length > 0 && onSelectNode && (
                        <div className="flex flex-wrap gap-1 shrink-0">
                          {diag.nodeIds.map((id) => (
                            <button
                              key={id}
                              type="button"
                              onClick={() => onSelectNode(id)}
                              className="px-1.5 py-0.5 rounded-sm border border-current/40 opacity-80 hover:opacity-100 cursor-pointer text-[10px]"
                            >
                              {id}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
      )}
    </div>
  );
}
