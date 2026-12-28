import { useEffect, useRef, useState } from "react";
import {
  Download,
  KeyRound,
  Play,
  ExternalLink,
  Radio,
  Square,
  Globe,
  Share2,
  Menu,
  MoreHorizontal,
  X,
} from "lucide-react";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { PROVIDER_DEFAULTS, type ByokConfig } from "../runtime/byok";

interface TopBarProps {
  byok: ByokConfig;
  isRunning: boolean;
  watchMode: boolean;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onToggleWatch: () => void;
  onExportBundle: () => void;
  onExportWorkspace: () => void;
  onOpenByok: () => void;
  onOpenPeerExplorer: () => void;
  onShare: () => Promise<boolean>;
  onRun: () => void;
  onCancelRun: () => void;
}

const MENU_ITEM_CLASS =
  "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-[11px] font-mono text-zinc-100 hover:bg-zinc-800 cursor-pointer";

export function TopBar({
  byok,
  isRunning,
  watchMode,
  sidebarOpen,
  onToggleSidebar,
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
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const handleShareClick = async () => {
    setMenuOpen(false);
    const ok = await onShare();
    setShareState(ok ? "copied" : "failed");
    window.setTimeout(() => setShareState("idle"), 1800);
  };

  return (
    <header className="relative z-40 shrink-0 border-b-2 border-zinc-700 bg-[#1A1A1E] px-2.5 sm:px-5 py-2 flex items-center justify-between gap-2 sm:gap-3">
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <Button
          variant="secondary"
          size="icon"
          className="lg:hidden shrink-0"
          onClick={onToggleSidebar}
          aria-label={sidebarOpen ? "Close workflow sidebar" : "Open workflow sidebar"}
          aria-expanded={sidebarOpen}
          aria-controls="workflow-sidebar"
          title={sidebarOpen ? "Close workflow sidebar" : "Open workflow sidebar"}
        >
          <Menu className="w-4 h-4" />
        </Button>
        <div className="min-w-0">
          <h1 className="text-[13px] sm:text-sm font-bold tracking-tight text-zinc-100 truncate">
            Open Agentic DAG Studio
          </h1>
          <p className="hidden sm:block text-[11px] text-zinc-400 truncate">
            Browser-native causal &amp; agentic workflow workbench
          </p>
        </div>
        <Badge
          variant={byok.provider === "demo" ? "info" : "success"}
          className="hidden md:inline-flex shrink-0"
        >
          {PROVIDER_DEFAULTS[byok.provider].label}
        </Badge>
        {watchMode && (
          <Badge variant="destructive" className="hidden sm:inline-flex shrink-0">
            <Radio className="w-3 h-3 animate-pulse" />
            Watching
          </Badge>
        )}
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <div className="hidden lg:flex 2xl:hidden items-center gap-1.5">
          <Button
            variant="secondary"
            size="icon"
            onClick={onOpenPeerExplorer}
            title="Discover and run peer agentic sites"
            aria-label="Discover Peers"
          >
            <Globe className="w-3.5 h-3.5 text-fuchsia-400" />
          </Button>
          <Button
            variant="secondary"
            size="icon"
            onClick={() => void handleShareClick()}
            title="Copy a shareable link to this DAG, layout, and run input"
            aria-label="Share workspace"
          >
            <Share2 className="w-3.5 h-3.5 text-cyan-400" />
          </Button>
          <Button
            variant="purple"
            size="icon"
            onClick={onOpenByok}
            title="BYOK LLM & Router Settings"
            aria-label="BYOK Keys"
          >
            <KeyRound className="w-3.5 h-3.5" />
          </Button>
        </div>

        <div className="hidden 2xl:flex items-center gap-2">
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
            onClick={() => void handleShareClick()}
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
        </div>

        <div className="relative 2xl:hidden" ref={menuRef}>
          <Button
            variant="secondary"
            size="icon"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label="More actions"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title="More actions"
          >
            {menuOpen ? <X className="w-4 h-4" /> : <MoreHorizontal className="w-4 h-4" />}
          </Button>
          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-full mt-2 w-60 max-w-[calc(100vw-1rem)] max-h-[70dvh] overflow-y-auto rounded-sm border-2 border-zinc-600 bg-[#1A1A1E] p-1.5 shadow-[4px_4px_0px_#09090b] z-50 space-y-1"
            >
              <div className="flex items-center justify-between px-2 py-1 text-[10px] font-mono text-zinc-500">
                <span>Provider</span>
                <span>{PROVIDER_DEFAULTS[byok.provider].label}</span>
              </div>
              <a
                href="/agent-manifest.json"
                target="_blank"
                rel="noreferrer"
                role="menuitem"
                className={MENU_ITEM_CLASS}
                onClick={() => setMenuOpen(false)}
              >
                agent-manifest.json
                <ExternalLink className="w-3 h-3 text-fuchsia-400" />
              </a>
              <button
                type="button"
                role="menuitem"
                className={MENU_ITEM_CLASS}
                onClick={() => {
                  setMenuOpen(false);
                  onExportBundle();
                }}
              >
                <Download className="w-3.5 h-3.5" />
                Export Bundle
              </button>
              <button
                type="button"
                role="menuitem"
                className={MENU_ITEM_CLASS}
                onClick={() => {
                  setMenuOpen(false);
                  onExportWorkspace();
                }}
              >
                <Download className="w-3.5 h-3.5 text-lime-400" />
                Export Workspace
              </button>
              <button
                type="button"
                role="menuitem"
                className={MENU_ITEM_CLASS}
                onClick={() => {
                  setMenuOpen(false);
                  onOpenPeerExplorer();
                }}
              >
                <Globe className="w-3.5 h-3.5 text-fuchsia-400" />
                Discover Peers
              </button>
              <button
                type="button"
                role="menuitem"
                className={MENU_ITEM_CLASS}
                onClick={() => void handleShareClick()}
              >
                <Share2 className="w-3.5 h-3.5 text-cyan-400" />
                Share Workspace Link
              </button>
              <button
                type="button"
                role="menuitem"
                className={MENU_ITEM_CLASS}
                onClick={() => {
                  setMenuOpen(false);
                  onOpenByok();
                }}
              >
                <KeyRound className="w-3.5 h-3.5" />
                BYOK Keys
              </button>
              <div className="pt-1 border-t border-zinc-800">
                <button
                  type="button"
                  role="menuitem"
                  className={MENU_ITEM_CLASS}
                  onClick={() => {
                    setMenuOpen(false);
                    onToggleWatch();
                  }}
                >
                  <Radio className={`w-3.5 h-3.5 ${watchMode ? "animate-pulse" : ""}`} />
                  {watchMode ? "Stop Watching (30s)" : "Watch 30s"}
                </button>
              </div>
            </div>
          )}
        </div>

        {isRunning ? (
          <Button
            variant="destructive"
            onClick={onCancelRun}
            title="Abort the current run"
            className="px-2 sm:px-3"
          >
            <Square className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Cancel Run</span>
            <span className="sm:hidden">Cancel</span>
          </Button>
        ) : (
          <Button
            onClick={onRun}
            title="Run the DAG (Ctrl/Cmd+Enter)"
            className="px-2 sm:px-3"
          >
            <Play className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Run in Browser</span>
            <span className="sm:hidden">Run</span>
          </Button>
        )}
      </div>

      {shareState !== "idle" && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-3 top-16 z-[60] rounded-sm border-2 px-2.5 py-1.5 text-[11px] font-mono shadow-[3px_3px_0px_#09090b] ${
            shareState === "copied"
              ? "border-lime-500 bg-lime-950/90 text-lime-200"
              : "border-rose-500 bg-rose-950/90 text-rose-200"
          }`}
        >
          {shareState === "copied" ? "Workspace link copied to clipboard." : "Could not copy workspace link."}
        </div>
      )}
    </header>
  );
}
