import { Download, KeyRound, Play, ExternalLink } from "lucide-react";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { PROVIDER_DEFAULTS, type ByokConfig } from "../runtime/byok";

interface TopBarProps {
  byok: ByokConfig;
  isRunning: boolean;
  onExportBundle: () => void;
  onOpenByok: () => void;
  onRun: () => void;
}

export function TopBar({
  byok,
  isRunning,
  onExportBundle,
  onOpenByok,
  onRun,
}: TopBarProps) {
  return (
    <header className="border-b border-slate-800 bg-[#111722] px-5 py-2.5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div>
          <h1 className="text-sm font-semibold tracking-tight text-slate-100">
            Open Agentic DAG Studio
          </h1>
          <p className="text-[11px] text-slate-400">
            Browser-native causal &amp; agentic workflow workbench
          </p>
        </div>
        <Badge variant="info" className="hidden sm:inline-flex">
          {PROVIDER_DEFAULTS[byok.provider].label}
        </Badge>
      </div>

      <div className="flex items-center gap-2">
        <a
          href="/agent-manifest.json"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-700 bg-slate-800/70 hover:bg-slate-700/80 text-[11px] font-mono text-slate-200 transition-colors"
        >
          agent-manifest.json
          <ExternalLink className="w-3 h-3 text-slate-400" />
        </a>
        <Button variant="secondary" onClick={onExportBundle}>
          <Download className="w-3.5 h-3.5" />
          Export Bundle
        </Button>
        <Button variant="secondary" onClick={onOpenByok}>
          <KeyRound className="w-3.5 h-3.5" />
          BYOK Keys
        </Button>
        <Button disabled={isRunning} onClick={onRun}>
          <Play className="w-3.5 h-3.5" />
          {isRunning ? "Running..." : "Run in Browser"}
        </Button>
      </div>
    </header>
  );
}
