import { useState } from "react";
import { Globe, Sparkles } from "lucide-react";
import type { TemplatePreset } from "../data/templates";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";

interface SidebarControlsProps {
  templates: TemplatePreset[];
  activeDagId: string;
  isGenerating: boolean;
  onSelectTemplate: (tpl: TemplatePreset) => void;
  onGenerateDag: (prompt: string) => void;
  onAddPeerSite: (url: string) => void;
}

export function SidebarControls({
  templates,
  activeDagId,
  isGenerating,
  onSelectTemplate,
  onGenerateDag,
  onAddPeerSite,
}: SidebarControlsProps) {
  const [prompt, setPrompt] = useState("");
  const [peerUrl, setPeerUrl] = useState("");

  const handleGenerate = () => {
    if (!prompt.trim()) return;
    onGenerateDag(prompt.trim());
  };

  const handleAddPeer = () => {
    if (!peerUrl.trim()) return;
    onAddPeerSite(peerUrl.trim());
    setPeerUrl("");
  };

  return (
    <aside className="lg:col-span-3 border-r border-slate-800 bg-[#111722]/70 p-4 flex flex-col gap-5 overflow-y-auto">
      <div className="space-y-2">
        <label className="block text-xs font-medium text-slate-200">
          Generate workflow from goal
        </label>
        <Textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={3}
          placeholder="Describe what to monitor or coordinate..."
        />
        <Button
          className="w-full"
          disabled={isGenerating || !prompt.trim()}
          onClick={handleGenerate}
        >
          <Sparkles className="w-3.5 h-3.5" />
          {isGenerating ? "Building DAG..." : "Build DAG"}
        </Button>
      </div>

      <div className="space-y-2">
        <div className="text-xs font-medium text-slate-200">Showcase templates</div>
        <div className="space-y-2">
          {templates.map((tpl) => {
            const active = activeDagId === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onSelectTemplate(tpl)}
                className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? "border-sky-500 bg-sky-950/30"
                    : "border-slate-800 bg-[#0B0F14] hover:border-slate-700"
                }`}
              >
                <div className="text-xs font-medium text-slate-100">{tpl.name}</div>
                <div className="text-[11px] text-slate-400 mt-1 leading-snug">
                  {tpl.description}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2 mt-auto pt-2 border-t border-slate-800/80">
        <label className="block text-xs font-medium text-slate-200">
          Connect peer agentic site
        </label>
        <div className="flex gap-1.5">
          <Input
            value={peerUrl}
            onChange={(e) => setPeerUrl(e.target.value)}
            placeholder="https://site.com/agent-manifest.json"
            className="font-mono text-[11px]"
          />
          <Button
            variant="secondary"
            size="icon"
            onClick={handleAddPeer}
            title="Add Peer Agentic Node"
          >
            <Globe className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>
    </aside>
  );
}
