import { useRef, useState, type DragEvent } from "react";
import { Globe, GripVertical, Sparkles, Upload, X } from "lucide-react";
import type { TemplatePreset } from "../data/templates";
import type { AgentNodeKind } from "../types/dag";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";

const PALETTE_ITEMS: Array<{ kind: AgentNodeKind; label: string; dot: string }> = [
  { kind: "trigger", label: "Trigger", dot: "bg-lime-400" },
  { kind: "data_fetch", label: "Data Fetch", dot: "bg-cyan-400" },
  { kind: "causal_agent", label: "Causal Agent", dot: "bg-purple-400" },
  { kind: "peer_agentic_site", label: "Peer Agentic Site", dot: "bg-fuchsia-400" },
  { kind: "loop", label: "Loop", dot: "bg-violet-400" },
  { kind: "gate", label: "Approval Gate", dot: "bg-rose-400" },
  { kind: "output", label: "Output", dot: "bg-emerald-400" },
];

interface SidebarControlsProps {
  templates: TemplatePreset[];
  activeDagId: string;
  isGenerating: boolean;
  open?: boolean;
  onClose?: () => void;
  onSelectTemplate: (tpl: TemplatePreset) => void;
  onGenerateDag: (prompt: string) => void;
  onAddPeerSite: (url: string) => void;
  onImportBundle: (jsonText: string) => {
    ok: boolean;
    kind?: "workspace" | "network";
    name?: string;
    error?: string;
  };
}

export function SidebarControls({
  templates,
  activeDagId,
  isGenerating,
  open = true,
  onClose,
  onSelectTemplate,
  onGenerateDag,
  onAddPeerSite,
  onImportBundle,
}: SidebarControlsProps) {
  const [prompt, setPrompt] = useState("");
  const [peerUrl, setPeerUrl] = useState("");
  const [importMessage, setImportMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleDragStart = (event: DragEvent<HTMLDivElement>, kind: AgentNodeKind, label: string) => {
    event.dataTransfer.setData("application/agent-node-kind", kind);
    event.dataTransfer.setData("application/agent-node-label", label);
    event.dataTransfer.effectAllowed = "move";
  };

  const handleFileImport = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        setImportMessage({ ok: false, text: "Import failed: file could not be read." });
        return;
      }
      const imported = onImportBundle(reader.result);
      setImportMessage(
        imported.ok
          ? {
              ok: true,
              text: `Imported ${imported.kind === "workspace" ? "workspace" : "network"} "${
                imported.name ?? file.name
              }".`,
            }
          : {
              ok: false,
              text: `Import failed for "${file.name}": ${
                imported.error ?? "not a valid network or workspace JSON"
              }.`,
            }
      );
      if (fileInputRef.current) fileInputRef.current.value = "";
    };
    reader.onerror = () => {
      setImportMessage({ ok: false, text: `Import failed: could not read "${file.name}".` });
    };
    reader.readAsText(file);
  };

  return (
    <aside
      id="workflow-sidebar"
      aria-label="Workflow builder"
      className={`fixed inset-y-0 left-0 z-50 w-80 max-w-[86vw] border-r-2 border-zinc-700 bg-[#18181b] p-3.5 flex flex-col gap-4 overflow-y-auto transition-transform duration-200 ease-out lg:static lg:z-auto lg:col-span-3 lg:w-auto lg:max-w-none lg:translate-x-0 lg:shadow-none ${
        open ? "translate-x-0 shadow-2xl" : "-translate-x-full"
      }`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800 pb-2 lg:hidden">
        <span className="text-xs font-bold text-zinc-100">Workflow Builder</span>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label="Close workflow sidebar"
          title="Close sidebar"
        >
          <X className="w-4 h-4" />
        </Button>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-zinc-200">Drag nodes onto canvas</span>
          <label className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-lime-400 cursor-pointer">
            <Upload className="w-3 h-3" />
            Import JSON
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              className="hidden"
              title="Import a network bundle or workspace snapshot"
              onChange={(e) => handleFileImport(e.target.files?.[0])}
            />
          </label>
        </div>
        {importMessage && (
          <p
            role="status"
            className={`text-[11px] font-mono break-words ${
              importMessage.ok ? "text-lime-300" : "text-rose-300"
            }`}
          >
            {importMessage.text}
          </p>
        )}
        <div className="grid grid-cols-2 gap-1.5">
          {PALETTE_ITEMS.map((item) => (
            <div
              key={item.kind}
              draggable
              onDragStart={(e) => handleDragStart(e, item.kind, item.label)}
              className="flex items-center gap-1.5 px-2 py-1.5 min-w-0 rounded-sm border border-zinc-700 bg-[#222228] hover:border-lime-400 cursor-grab active:cursor-grabbing text-[11px] text-zinc-200 select-none"
              title="Drag onto the canvas"
            >
              <GripVertical className="w-3 h-3 text-zinc-500 shrink-0" />
              <span className={`w-2 h-2 rounded-full shrink-0 ${item.dot}`} />
              <span className="truncate">{item.label}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-2 pt-2 border-t border-zinc-800">
        <label className="block text-xs font-semibold text-zinc-200">
          Generate workflow from goal
        </label>
        <Textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={2}
          placeholder="Describe what to monitor or coordinate..."
        />
        <Button
          variant="purple"
          className="w-full"
          disabled={isGenerating || !prompt.trim()}
          onClick={() => prompt.trim() && onGenerateDag(prompt.trim())}
        >
          <Sparkles className="w-3.5 h-3.5" />
          {isGenerating ? "Building DAG..." : "Build DAG"}
        </Button>
      </div>

      <div className="space-y-1.5 pt-2 border-t border-zinc-800">
        <div className="text-xs font-semibold text-zinc-200">Showcase templates</div>
        <div className="space-y-1.5">
          {templates.map((tpl) => {
            const active = activeDagId === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onSelectTemplate(tpl)}
                className={`w-full text-left p-2.5 rounded-sm border-2 transition-colors cursor-pointer ${
                  active
                    ? "border-fuchsia-500 bg-[#261a24]"
                    : "border-zinc-700 bg-[#121215] hover:border-zinc-500"
                }`}
              >
                <div className="text-xs font-semibold text-zinc-100">{tpl.name}</div>
                <div className="text-[11px] text-zinc-400 mt-0.5 line-clamp-2">
                  {tpl.description}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-1.5 mt-auto pt-2 border-t border-zinc-800">
        <label className="block text-xs font-semibold text-zinc-200">
          Connect peer agentic site
        </label>
        <div className="flex gap-1.5">
          <Input
            value={peerUrl}
            onChange={(e) => setPeerUrl(e.target.value)}
            placeholder="https://site.com/agent-manifest.json"
            className="font-mono text-[11px] min-w-0"
          />
          <Button
            variant="secondary"
            size="icon"
            onClick={() => {
              if (!peerUrl.trim()) return;
              onAddPeerSite(peerUrl.trim());
              setPeerUrl("");
            }}
            title="Add Peer Agentic Node"
            aria-label="Add Peer Agentic Node"
          >
            <Globe className="w-3.5 h-3.5 text-fuchsia-400" />
          </Button>
        </div>
      </div>
    </aside>
  );
}
