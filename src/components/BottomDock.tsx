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
  compiled: { manifest: CompiledNetworkManifest; network: CompiledNetworkJson };
  activeTab: "runs" | "grid" | "spec";
  onTabChange: (tab: "runs" | "grid" | "spec") => void;
  onDownloadJson: (filename: string, payload: unknown) => void;
  onDownloadText: (filename: string, content: string, mime: string) => void;
  onDownloadHtml: () => void;
  onImportRunHistory: (jsonText: string) => {
    ok: boolean;
    added?: number;
    skipped?: number;
    error?: string;
  };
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
  compiled,
  activeTab,
  onTabChange,
  onDownloadJson,
  onDownloadText,
  onDownloadHtml,
  onImportRunHistory,
}: BottomDockProps) {
  const [heightPx, setHeightPx] = useState(224);
  const dragStartY = useRef<number | null>(null);
  const dragStartH = useRef<number>(224);

  const handleResizeStart = (e: React.MouseEvent) => {
    dragStartY.current = e.clientY;
    dragStartH.current = heightPx;

    const onMove = (ev: MouseEvent) => {
      if (dragStartY.current === null) return;
      const delta = dragStartY.current - ev.clientY;
      setHeightPx(Math.max(140, Math.min(480, dragStartH.current + delta)));
    };
    const onUp = () => {
      dragStartY.current = null;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <div
      style={{ height: `${heightPx}px` }}
      className="border-t-2 border-zinc-700 bg-[#18181b] flex flex-col shrink-0"
    >
      {/* Draggable resize handle */}
      <div
        onMouseDown={handleResizeStart}
        className="h-2 bg-[#121215] hover:bg-purple-600/50 cursor-row-resize flex items-center justify-center border-b border-zinc-800 transition-colors"
        title="Drag to resize panel"
      >
        <GripHorizontal className="w-4 h-3 text-zinc-500" />
      </div>

      <div className="px-4 py-1.5 border-b border-zinc-700 flex items-center justify-between gap-4">
        <div className="flex items-center gap-5 text-xs">
          <button
            type="button"
            onClick={() => onTabChange("runs")}
            className={`font-semibold cursor-pointer transition-colors ${
              activeTab === "runs" ? "text-lime-400" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Causal &amp; Output View ({logs.length})
          </button>
          <button
            type="button"
            onClick={() => onTabChange("grid")}
            className={`font-semibold cursor-pointer transition-colors ${
              activeTab === "grid" ? "text-fuchsia-400" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Airflow Run Grid
          </button>
          <button
            type="button"
            onClick={() => onTabChange("spec")}
            className={`font-semibold cursor-pointer transition-colors ${
              activeTab === "spec" ? "text-purple-400" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Open Agentic Spec (.json)
          </button>
        </div>

        <Button
          variant="ghost"
          size="sm"
          onClick={() => setHeightPx((h) => (h > 260 ? 224 : 360))}
          title={heightPx > 260 ? "Collapse panel" : "Expand panel"}
        >
          {heightPx > 260 ? (
            <ChevronDown className="w-3.5 h-3.5" />
          ) : (
            <ChevronUp className="w-3.5 h-3.5" />
          )}
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 text-xs">
        {activeTab === "runs" ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-mono text-zinc-500">
                Export the latest run for audits or bug reports
              </span>
              <div className="flex gap-2">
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
        ) : (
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
              <div className="flex gap-2">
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
            <pre className="font-mono text-[11px] text-zinc-300 whitespace-pre-wrap">
              {JSON.stringify(compiled, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
