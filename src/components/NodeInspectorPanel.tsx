import type { AgentDagNode, AgentNodeKind } from "../types/dag";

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
    <div className="w-72 border-l border-slate-800 bg-slate-900/95 p-4 flex flex-col gap-3 overflow-y-auto text-xs">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-slate-100">Edit Node</h3>
        <button
          type="button"
          onClick={onClose}
          className="text-slate-400 hover:text-slate-200"
        >
          Close
        </button>
      </div>

      <div className="text-[11px] font-mono text-slate-500">ID: {node.id}</div>

      <div>
        <label className="block text-slate-400 mb-1">Label</label>
        <input
          value={node.data.label}
          onChange={(e) => updateData({ label: e.target.value })}
          className="w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
        />
      </div>

      <div>
        <label className="block text-slate-400 mb-1">Node Kind</label>
        <select
          value={node.data.kind}
          onChange={(e) => updateData({ kind: e.target.value as AgentNodeKind })}
          className="w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
        >
          {NODE_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {kind}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-slate-400 mb-1">Instructions</label>
        <textarea
          value={node.data.instructions ?? ""}
          onChange={(e) => updateData({ instructions: e.target.value })}
          rows={4}
          className="w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
        />
      </div>

      {node.data.kind === "peer_agentic_site" && (
        <div>
          <label className="block text-slate-400 mb-1">Peer Manifest URL</label>
          <input
            value={node.data.peerManifestUrl ?? ""}
            onChange={(e) => updateData({ peerManifestUrl: e.target.value })}
            placeholder="https://example.com/agent-manifest.json"
            className="w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-1.5 font-mono text-slate-100"
          />
        </div>
      )}

      {node.data.lastOutput && (
        <div>
          <label className="block text-slate-400 mb-1">Last Output</label>
          <div className="rounded bg-slate-950 border border-slate-800 p-2 text-[11px] text-slate-300 max-h-32 overflow-y-auto whitespace-pre-wrap">
            {node.data.lastOutput}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => onDelete(node.id)}
        className="mt-auto px-3 py-1.5 rounded bg-rose-950/70 hover:bg-rose-900 border border-rose-800 text-rose-200 font-medium"
      >
        Delete Node
      </button>
    </div>
  );
}
