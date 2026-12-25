import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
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

interface BottomDockProps {
  dagId: string;
  nodes: AgentDagNode[];
  logs: NodeRunLog[];
  runHistory: DagRunRecord[];
  isRunning: boolean;
  validation: SpecValidationResult;
  compiled: { manifest: CompiledNetworkManifest; network: CompiledNetworkJson };
  activeTab: "runs" | "grid" | "spec";
  onTabChange: (tab: "runs" | "grid" | "spec") => void;
  onDownloadJson: (filename: string, payload: unknown) => void;
}

export function BottomDock({
  dagId,
  nodes,
  logs,
  runHistory,
  isRunning,
  validation,
  compiled,
  activeTab,
  onTabChange,
  onDownloadJson,
}: BottomDockProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div
      className={`border-t-2 border-zinc-700 bg-[#1A1A1E] flex flex-col transition-all ${
        expanded ? "h-80" : "h-56"
      }`}
    >
      <div className="px-4 py-2 border-b-2 border-zinc-700 flex items-center justify-between gap-4">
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
          onClick={() => setExpanded((v) => !v)}
          title={expanded ? "Collapse panel" : "Expand panel"}
        >
          {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 text-xs">
        {activeTab === "runs" ? (
          <CausalSummaryView logs={logs} isRunning={isRunning} />
        ) : activeTab === "grid" ? (
          <AirflowRunGrid dagId={dagId} nodes={nodes} history={runHistory} />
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
