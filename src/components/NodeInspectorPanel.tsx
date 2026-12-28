import { Copy } from "lucide-react";
import type { AgentDagNode, AgentNodeKind } from "../types/dag";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";

interface NodeInspectorPanelProps {
  node: AgentDagNode;
  onChange: (updated: AgentDagNode) => void;
  onDuplicate: (node: AgentDagNode) => void;
  onDelete: (nodeId: string) => void;
  onClose: () => void;
}

const NODE_KINDS: AgentNodeKind[] = [
  "trigger",
  "data_fetch",
  "peer_agentic_site",
  "causal_agent",
  "loop",
  "gate",
  "output",
];

export function NodeInspectorPanel({
  node,
  onChange,
  onDuplicate,
  onDelete,
  onClose,
}: NodeInspectorPanelProps) {
  const updateData = (patch: Partial<AgentDagNode["data"]>) => {
    const nextKind = patch.kind ?? node.data.kind;
    onChange({
      ...node,
      type: nextKind,
      data: { ...node.data, ...patch },
    });
  };

  return (
    <div className="absolute inset-y-0 right-0 z-20 w-[min(20rem,calc(100vw-1rem))] max-w-full border-l-2 border-zinc-700 bg-[#18181b] p-3 sm:p-4 flex flex-col gap-3 overflow-y-auto text-xs shadow-[-8px_0_16px_rgba(0,0,0,0.35)] md:static md:z-auto md:w-72 md:shrink-0 md:shadow-none">
      <div className="flex items-center justify-between">
        <h3 className="font-bold text-zinc-100">Edit Node</h3>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>

      <div className="text-[11px] font-mono text-zinc-500">ID: {node.id}</div>

      <div>
        <label className="block text-zinc-300 font-medium mb-1">Label</label>
        <Input
          value={node.data.label}
          onChange={(e) => updateData({ label: e.target.value })}
        />
      </div>

      <div>
        <label className="block text-zinc-300 font-medium mb-1">Node Kind</label>
        <select
          value={node.data.kind}
          onChange={(e) => updateData({ kind: e.target.value as AgentNodeKind })}
          className="w-full h-8 rounded-sm bg-[#121215] border-2 border-zinc-700 px-2.5 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
        >
          {NODE_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {kind}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-zinc-300 font-medium mb-1">Instructions</label>
        <Textarea
          value={node.data.instructions ?? ""}
          onChange={(e) => updateData({ instructions: e.target.value })}
          rows={4}
        />
      </div>

      {node.data.kind === "data_fetch" && (
        <div className="space-y-1.5">
          <label className="block text-zinc-300 font-medium">Live Data URL (JSON/Text)</label>
          <Input
            value={node.data.dataUrl ?? ""}
            onChange={(e) => updateData({ dataUrl: e.target.value })}
            placeholder="https://api.coingecko.com/api/v3/..."
            className="font-mono"
          />
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() =>
                updateData({
                  dataUrl:
                    "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum&vs_currencies=usd",
                })
              }
              className="px-1.5 py-0.5 rounded-sm bg-zinc-800 hover:bg-zinc-700 text-[10px] text-cyan-300 cursor-pointer"
            >
              CoinGecko BTC/ETH
            </button>
            <button
              type="button"
              onClick={() =>
                updateData({
                  dataUrl: "https://hacker-news.firebaseio.com/v0/topstories.json",
                })
              }
              className="px-1.5 py-0.5 rounded-sm bg-zinc-800 hover:bg-zinc-700 text-[10px] text-cyan-300 cursor-pointer"
            >
              HackerNews IDs
            </button>
          </div>
        </div>
      )}

      {node.data.kind === "peer_agentic_site" && (
        <div>
          <label className="block text-zinc-300 font-medium mb-1">Peer Manifest URL</label>
          <Input
            value={node.data.peerManifestUrl ?? ""}
            onChange={(e) => updateData({ peerManifestUrl: e.target.value })}
            placeholder="https://example.com/agent-manifest.json"
            className="font-mono"
          />
        </div>
      )}

      {node.data.kind === "gate" && (
        <div className="space-y-1.5 rounded-sm border-2 border-rose-500/40 bg-rose-950/20 p-2.5">
          <label className="flex items-start gap-2 text-zinc-200 cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5 accent-rose-400"
              checked={node.data.gateApproved === true}
              onChange={(e) => updateData({ gateApproved: e.target.checked })}
            />
            <span>
              <span className="font-semibold">Approved</span>
              <span className="block text-[11px] text-zinc-400">
                When unchecked, execution stops at this gate and downstream nodes are skipped.
              </span>
            </span>
          </label>
        </div>
      )}

      <div className="space-y-2 rounded-sm border border-zinc-700 bg-[#121215] p-2.5">
        <div className="text-[11px] font-semibold text-zinc-200">LLM Tuning (optional)</div>
        <div>
          <label className="block text-zinc-300 font-medium mb-1">
            Model Override
          </label>
          <Input
            value={node.data.modelOverride ?? ""}
            onChange={(e) => updateData({ modelOverride: e.target.value || undefined })}
            placeholder="Use global BYOK model"
            className="font-mono text-[11px]"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-zinc-300 font-medium mb-1">Temperature</label>
            <Input
              type="number"
              min={0}
              max={2}
              step={0.1}
              value={node.data.temperature ?? ""}
              placeholder="0.3"
              onChange={(e) => {
                if (e.target.value === "") {
                  updateData({ temperature: undefined });
                  return;
                }
                const parsed = Number.parseFloat(e.target.value);
                updateData({
                  temperature: Number.isFinite(parsed)
                    ? Math.min(2, Math.max(0, parsed))
                    : undefined,
                });
              }}
            />
          </div>
          <div>
            <label className="block text-zinc-300 font-medium mb-1">Max Tokens</label>
            <Input
              type="number"
              min={1}
              max={32768}
              step={1}
              value={node.data.maxTokens ?? ""}
              placeholder="Provider default"
              onChange={(e) => {
                if (e.target.value === "") {
                  updateData({ maxTokens: undefined });
                  return;
                }
                const parsed = Number.parseInt(e.target.value, 10);
                updateData({
                  maxTokens: Number.isFinite(parsed)
                    ? Math.min(32768, Math.max(1, parsed))
                    : undefined,
                });
              }}
            />
          </div>
        </div>
        <p className="text-[10px] text-zinc-500">
          Overrides the global model and request parameters for this node only; cost estimates
          use the overridden model.
        </p>
      </div>

      <div>
        <label className="block text-zinc-300 font-medium mb-1">
          Retries on transient failure (0–3)
        </label>
        <Input
          type="number"
          min={0}
          max={3}
          value={node.data.retries ?? 0}
          onChange={(e) => {
            const parsed = Number.parseInt(e.target.value, 10);
            updateData({
              retries: Number.isFinite(parsed)
                ? Math.min(3, Math.max(0, parsed))
                : 0,
            });
          }}
        />
        <p className="text-[11px] text-zinc-400 mt-1">
          Retries timeouts, network errors, HTTP 429, and 5xx responses with backoff. 4xx
          auth/validation errors and approval gate blocks are never retried.
        </p>
      </div>

      {node.data.kind === "loop" && (
        <div>
          <label className="block text-zinc-300 font-medium mb-1">
            Max Iterations (1–5)
          </label>
          <Input
            type="number"
            min={1}
            max={5}
            value={node.data.maxIterations ?? 2}
            onChange={(e) => {
              const parsed = Number.parseInt(e.target.value, 10);
              updateData({
                maxIterations: Number.isFinite(parsed)
                  ? Math.min(5, Math.max(1, parsed))
                  : 2,
              });
            }}
          />
          <p className="text-[11px] text-zinc-400 mt-1">
            Repeats this step with feedback from the previous iteration; stops early when output stabilizes.
          </p>
        </div>
      )}

      {node.data.lastOutput && (
        <div>
          <label className="block text-zinc-300 font-medium mb-1">Last Output</label>
          <div className="rounded-sm bg-[#121215] border-2 border-zinc-700 p-2 text-[11px] text-zinc-300 max-h-32 overflow-y-auto whitespace-pre-wrap">
            {node.data.lastOutput}
          </div>
        </div>
      )}

      <div className="mt-auto grid grid-cols-2 gap-2 pt-2">
        <Button variant="secondary" onClick={() => onDuplicate(node)}>
          <Copy className="w-3.5 h-3.5" />
          Duplicate
        </Button>
        <Button variant="destructive" onClick={() => onDelete(node.id)}>
          Delete
        </Button>
      </div>
    </div>
  );
}
