import type { AgentDagNode, AgentNodeKind } from "../types/dag";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";

interface NodeInspectorPanelProps {
  node: AgentDagNode;
  onChange: (updated: AgentDagNode) => void;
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
    <div className="w-72 border-l-2 border-zinc-700 bg-[#1A1A1E] p-4 flex flex-col gap-3 overflow-y-auto text-xs">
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

      {node.data.lastOutput && (
        <div>
          <label className="block text-zinc-300 font-medium mb-1">Last Output</label>
          <div className="rounded-sm bg-[#121215] border-2 border-zinc-700 p-2 text-[11px] text-zinc-300 max-h-32 overflow-y-auto whitespace-pre-wrap">
            {node.data.lastOutput}
          </div>
        </div>
      )}

      <Button
        variant="destructive"
        className="mt-auto"
        onClick={() => onDelete(node.id)}
      >
        Delete Node
      </Button>
    </div>
  );
}
