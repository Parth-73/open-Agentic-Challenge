import { useState } from "react";
import { Download, KeyRound, Play, ExternalLink, Radio, Square, Globe, Share2 } from "lucide-react";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { PROVIDER_DEFAULTS, type ByokConfig } from "../runtime/byok";

interface TopBarProps {
  byok: ByokConfig;
  isRunning: boolean;
  watchMode: boolean;
  onToggleWatch: () => void;
  onExportBundle: () => void;
  onExportWorkspace: () => void;
  onOpenByok: () => void;
  onOpenPeerExplorer: () => void;
  onShare: () => Promise<boolean>;
  onRun: () => void;
  onCancelRun: () => void;
}

export function TopBar({
  byok,
  isRunning,
  watchMode,
  onToggleWatch,
  onExportBundle,
  onExportWorkspace,
  onOpenByok,
  onOpenPeerExplorer,
  onShare,
  onRun,
  onCancelRun,
}: TopBarProps) {
  const [shareState, setShareState] = useState<"idle" | "copied" | "failed">("idle");

  const handleShareClick = async () => {
    const ok = await onShare();
    setShareState(ok ? "copied" : "failed");
    window.setTimeout(() => setShareState("idle"), 1800);
  };

  return (
    <header className="border-b-2 border-zinc-700 bg-[#1A1A1E] px-5 py-2.5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div>
          <h1 className="text-sm font-bold tracking-tight text-zinc-100">
            Open Agentic DAG Studio
          </h1>
          <p className="text-[11px] text-zinc-400">
            Browser-native causal &amp; agentic workflow workbench
          </p>
        </div>
        <Badge variant={byok.provider === "demo" ? "info" : "success"} className="hidden sm:inline-flex">
          {PROVIDER_DEFAULTS[byok.provider].label}
        </Badge>
      </div>

      <div className="flex items-center gap-2">
        <a
          href="/agent-manifest.json"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-sm border-2 border-zinc-600 bg-[#242429] hover:border-fuchsia-500 text-[11px] font-mono text-zinc-100 transition-colors"
        >
          agent-manifest.json
          <ExternalLink className="w-3 h-3 text-fuchsia-400" />
        </a>
        <Button variant="secondary" onClick={onExportBundle}>
          <Download className="w-3.5 h-3.5" />
          Export Bundle
        </Button>
        <Button
          variant="secondary"
          onClick={onExportWorkspace}
          title="Download a full workspace snapshot (DAG, node positions, layout, and run input)"
        >
          <Download className="w-3.5 h-3.5 text-lime-400" />
          Export Workspace
        </Button>
        <Button variant="secondary" onClick={onOpenPeerExplorer} title="Discover and run peer agentic sites">
          <Globe className="w-3.5 h-3.5 text-fuchsia-400" />
          Discover Peers
        </Button>
        <Button
          variant="secondary"
          onClick={handleShareClick}
          title="Copy a shareable link to this DAG, layout, and run input"
        >
          <Share2 className="w-3.5 h-3.5 text-cyan-400" />
          {shareState === "copied" ? "Link Copied!" : shareState === "failed" ? "Copy Failed" : "Share"}
        </Button>
        <Button variant="purple" onClick={onOpenByok}>
          <KeyRound className="w-3.5 h-3.5" />
          BYOK Keys
        </Button>
        <Button
          variant={watchMode ? "destructive" : "secondary"}
          onClick={onToggleWatch}
          title="Run immediately, then re-run the DAG every 30s while the tab is open"
        >
          <Radio className={`w-3.5 h-3.5 ${watchMode ? "animate-pulse" : ""}`} />
          {watchMode ? "Watching (30s)" : "Watch 30s"}
        </Button>
        {isRunning ? (
          <Button variant="destructive" onClick={onCancelRun} title="Abort the current run">
            <Square className="w-3.5 h-3.5" />
            Cancel Run
          </Button>
        ) : (
          <Button onClick={onRun} title="Run the DAG (Ctrl/Cmd+Enter)">
            <Play className="w-3.5 h-3.5" />
            Run in Browser
          </Button>
        )}
      </div>
    </header>
  );
}
