import { useCallback, useMemo, useState } from "react";
import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  Background,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
} from "@xyflow/react";
import { Play, Sparkles, KeyRound, Download, Globe, Plus, LayoutGrid } from "lucide-react";
import { DAG_TEMPLATES } from "./data/templates";
import { compileDagToAgenticSpec, validateDagSpec } from "./compiler/specCompiler";
import { AgentNodeCard } from "./components/AgentNodeCard";
import { ByokModal } from "./components/ByokModal";
import { NodeInspectorPanel } from "./components/NodeInspectorPanel";
import {
  AirflowRunGrid,
  loadRunHistory,
  saveRunRecord,
  type DagRunRecord,
} from "./components/AirflowRunGrid";
import {
  loadByokConfig,
  PROVIDER_DEFAULTS,
  saveByokConfig,
  type ByokConfig,
} from "./runtime/byok";
import {
  executeDagInBrowser,
  generateDagFromPrompt,
  type NodeRunLog,
} from "./runtime/browserRunner";
import type { AgentDagSpec, NodeRunStatus } from "./types/dag";
import { layoutDagNodes } from "./utils/layoutDag";

const NODE_TYPES = {
  trigger: AgentNodeCard,
  data_fetch: AgentNodeCard,
  peer_agentic_site: AgentNodeCard,
  causal_agent: AgentNodeCard,
  loop: AgentNodeCard,
  gate: AgentNodeCard,
  output: AgentNodeCard,
};

export default function App() {
  const [activeDag, setActiveDag] = useState<AgentDagSpec>(DAG_TEMPLATES[0]);
  const [prompt, setPrompt] = useState("");
  const [runInput, setRunInput] = useState("");
  const [peerUrl, setPeerUrl] = useState("");
  const [byok, setByok] = useState<ByokConfig>(() => loadByokConfig());
  const [showByok, setShowByok] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [logs, setLogs] = useState<NodeRunLog[]>([]);
  const [logs, setLogs] = useState<NodeRunLog[]>([]);
  const [runHistory, setRunHistory] = useState<DagRunRecord[]>(() => loadRunHistory());
  const [activeTab, setActiveTab] = useState<"runs" | "grid" | "spec">("runs");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const selectedNode = useMemo(
    () => activeDag.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [activeDag.nodes, selectedNodeId]
  );

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    setActiveDag((prev) => {
      const rfNodes: Node[] = prev.nodes.map((n) => ({
        id: n.id,
        type: n.type,
        position: n.position,
        data: n.data as unknown as Record<string, unknown>,
      }));
      const nextRf = applyNodeChanges(changes, rfNodes);
      const byId = new Map(prev.nodes.map((n) => [n.id, n]));
      return {
        ...prev,
        nodes: nextRf
          .map((rn) => {
            const orig = byId.get(rn.id);
            return orig ? { ...orig, position: rn.position } : null;
          })
          .filter((n): n is NonNullable<typeof n> => n !== null),
      };
    });
  }, []);

  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    setActiveDag((prev) => {
      const nextEdges = applyEdgeChanges<Edge>(changes, prev.edges as Edge[]);
      return {
        ...prev,
        edges: nextEdges.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          label: typeof e.label === "string" ? e.label : undefined,
        })),
      };
    });
  }, []);

  const onConnect = useCallback((connection: Connection) => {
    setActiveDag((prev) => {
      const nextEdges = addEdge(connection, prev.edges as Edge[]);
      return {
        ...prev,
        edges: nextEdges.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          label: typeof e.label === "string" ? e.label : undefined,
        })),
      };
    });
  }, []);

  const handleAddNode = () => {
    const id = `agent_${Date.now().toString().slice(-4)}`;
    const newNode = {
      id,
      type: "causal_agent" as const,
      position: { x: 80, y: 80 },
      data: {
        label: "New Agent Node",
        kind: "causal_agent" as const,
        instructions: "Describe what this agent should analyze or do.",
        status: "idle" as const,
      },
    };
    setActiveDag((prev) => ({
      ...prev,
      nodes: layoutDagNodes([...prev.nodes, newNode], prev.edges),
    }));
    setSelectedNodeId(id);
  };

  const handleAutoLayout = () => {
    setActiveDag((prev) => ({
      ...prev,
      nodes: layoutDagNodes(prev.nodes, prev.edges),
    }));
  };

  const compiled = useMemo(() => compileDagToAgenticSpec(activeDag), [activeDag]);
  const validation = useMemo(() => validateDagSpec(activeDag), [activeDag]);

  const flowNodes: Node[] = useMemo(
    () =>
      activeDag.nodes.map((n) => ({
        id: n.id,
        type: n.type,
        position: n.position,
        data: n.data as unknown as Record<string, unknown>,
      })),
    [activeDag.nodes]
  );

  const flowEdges: Edge[] = useMemo(
    () =>
      activeDag.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        label: e.label,
        animated: isRunning,
        style: { stroke: "#6366f1" },
        labelStyle: { fill: "#cbd5e1", fontSize: 10 },
      })),
    [activeDag.edges, isRunning]
  );

  const handleSelectTemplate = (tpl: AgentDagSpec) => {
    setActiveDag(tpl);
    setLogs([]);
  };

  const handleGenerate = async () => {
    if (!prompt.trim()) return;
    setIsGenerating(true);
    try {
      const next = await generateDagFromPrompt(prompt.trim(), byok);
      setActiveDag(next);
      setLogs([]);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAddPeerNode = () => {
    if (!peerUrl.trim()) return;
    const id = `peer_${activeDag.nodes.length + 1}`;
    const newNode = {
      id,
      type: "peer_agentic_site" as const,
      position: { x: 0, y: 0 },
      data: {
        label: "Imported Peer Site",
        kind: "peer_agentic_site" as const,
        peerManifestUrl: peerUrl.trim(),
        instructions: `Query peer agentic site at ${peerUrl.trim()}`,
        status: "idle" as const,
      },
    };
    const lastNode = activeDag.nodes[activeDag.nodes.length - 1];
    const nextNodes = [...activeDag.nodes, newNode];
    const nextEdges = lastNode
      ? [
          ...activeDag.edges,
          { id: `e_${id}`, source: lastNode.id, target: id, label: "peer-call" },
        ]
      : activeDag.edges;

    setActiveDag({
      ...activeDag,
      nodes: layoutDagNodes(nextNodes, nextEdges),
      edges: nextEdges,
    });
    setPeerUrl("");
  };

  const handleRun = async () => {
    setIsRunning(true);
    setLogs([]);
    setActiveTab("runs");

    const updateNodeStatus = (nodeId: string, status: NodeRunStatus, output?: string) => {
      setActiveDag((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) =>
          n.id === nodeId
            ? { ...n, data: { ...n.data, status, ...(output ? { lastOutput: output } : {}) } }
            : n
        ),
      }));
    };

    try {
      const start = performance.now();
      const runLogs = await executeDagInBrowser(activeDag, runInput, byok, updateNodeStatus);
      setLogs(runLogs);
      const nextHistory = saveRunRecord({
        runId: `run_${Date.now()}`,
        dagId: activeDag.id,
        timestamp: new Date().toLocaleTimeString(),
        totalMs: Math.round(performance.now() - start),
        logs: runLogs,
      });
      setRunHistory(nextHistory);
    } finally {
      setIsRunning(false);
    }
  };

  const downloadJson = (filename: string, payload: unknown) => {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadSpec = () => {
    downloadJson(`${activeDag.id}.agentic-bundle.json`, compiled);
  };

  return (
    <div className="h-screen flex flex-col bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold tracking-tight">Open Agentic DAG Studio</h1>
          <p className="text-xs text-slate-400">
            Browser-native causal &amp; agentic workflow builder ·{" "}
            <span className="text-indigo-400">{PROVIDER_DEFAULTS[byok.provider].label}</span>
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <a
            href="/agent-manifest.json"
            target="_blank"
            rel="noreferrer"
            className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 font-mono"
          >
            agent-manifest.json
          </a>
          <button
            type="button"
            onClick={handleDownloadSpec}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700"
          >
            <Download className="w-3.5 h-3.5" />
            Export Spec
          </button>
          <button
            type="button"
            onClick={() => setShowByok(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700"
          >
            <KeyRound className="w-3.5 h-3.5" />
            BYOK
          </button>
          <button
            type="button"
            disabled={isRunning}
            onClick={handleRun}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 font-medium"
          >
            <Play className="w-3.5 h-3.5" />
            {isRunning ? "Running..." : "Run in Browser"}
          </button>
        </div>
      </header>

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
        {/* Left Sidebar */}
        <aside className="lg:col-span-3 border-r border-slate-800 p-4 space-y-5 overflow-y-auto">
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-300">
              1. Generate DAG from Natural Language
            </label>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. Track semiconductor tariffs, analyze 1st & 2nd order effects on NVDA & TSMC..."
              className="w-full h-20 rounded bg-slate-900 border border-slate-700 p-2 text-xs"
            />
            <button
              type="button"
              disabled={isGenerating || !prompt.trim()}
              onClick={handleGenerate}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-medium"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {isGenerating ? "Generating..." : "Auto-Generate DAG"}
            </button>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-300">
              2. Starter Templates
            </label>
            {DAG_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleSelectTemplate(tpl)}
                className={`w-full text-left p-2.5 rounded border text-xs ${
                  activeDag.id === tpl.id
                    ? "border-indigo-500 bg-indigo-950/40"
                    : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
                }`}
              >
                <div className="font-medium text-slate-100">{tpl.name}</div>
                <div className="text-slate-400 mt-0.5 text-[11px]">{tpl.description}</div>
              </button>
            ))}
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-300">
              3. Import Peer Agentic Site (URL)
            </label>
            <div className="flex gap-1.5">
              <input
                value={peerUrl}
                onChange={(e) => setPeerUrl(e.target.value)}
                placeholder="https://site.com/agent-manifest.json"
                className="flex-1 rounded bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs font-mono"
              />
              <button
                type="button"
                onClick={handleAddPeerNode}
                className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs"
                title="Add Peer Agentic Node"
              >
                <Globe className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300">
              4. Run Input / Query
            </label>
            <input
              value={runInput}
              onChange={(e) => setRunInput(e.target.value)}
              placeholder="Optional input for this run..."
              className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs"
            />
          </div>
        </aside>

        {/* Center Canvas + Bottom Inspector */}
        <section className="lg:col-span-9 flex flex-col min-h-0">
          <div className="flex-1 min-h-[320px] flex min-w-0">
            <div className="flex-1 min-w-0">
              <ReactFlow
                nodes={flowNodes}
                edges={flowEdges}
                nodeTypes={NODE_TYPES}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                onNodeClick={(_, node) => setSelectedNodeId(node.id)}
                onPaneClick={() => setSelectedNodeId(null)}
                fitView
                colorMode="dark"
              >
                <Background gap={18} color="#1e293b" />
                <Controls />
                <MiniMap nodeColor="#4f46e5" maskColor="rgba(2, 6, 23, 0.7)" />
                <Panel position="top-right" className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={handleAddNode}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-100"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Node
                  </button>
                  <button
                    type="button"
                    onClick={handleAutoLayout}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-100"
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    Auto-Layout
                  </button>
                </Panel>
              </ReactFlow>
            </div>
            {selectedNode && (
              <NodeInspectorPanel
                node={selectedNode}
                onChange={(updated) =>
                  setActiveDag((prev) => ({
                    ...prev,
                    nodes: prev.nodes.map((n) => (n.id === updated.id ? updated : n)),
                  }))
                }
                onDelete={(nodeId) => {
                  setActiveDag((prev) => ({
                    ...prev,
                    nodes: prev.nodes.filter((n) => n.id !== nodeId),
                    edges: prev.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
                  }));
                  setSelectedNodeId(null);
                }}
                onClose={() => setSelectedNodeId(null)}
              />
            )}
          </div>

          <div className="h-56 border-t border-slate-800 bg-slate-900/70 flex flex-col">
            <div className="px-4 py-2 border-b border-slate-800 flex items-center gap-4 text-xs">
              <button
                type="button"
                onClick={() => setActiveTab("runs")}
                className={`font-medium ${
                  activeTab === "runs" ? "text-indigo-400" : "text-slate-400"
                }`}
              >
                Live Run Logs ({logs.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("grid")}
                className={`font-medium ${
                  activeTab === "grid" ? "text-indigo-400" : "text-slate-400"
                }`}
              >
                Airflow Run Grid
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("spec")}
                className={`font-medium ${
                  activeTab === "spec" ? "text-indigo-400" : "text-slate-400"
                }`}
              >
                Compiled Open Agentic Spec (.json)
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 text-xs">
              {activeTab === "runs" ? (
                logs.length === 0 ? (
                  <p className="text-slate-500">
                    Click &ldquo;Run in Browser&rdquo; to execute the DAG client-side.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {logs.map((log) => (
                      <div
                        key={log.nodeId}
                        className="rounded border border-slate-800 bg-slate-950/70 p-2.5"
                      >
                        <div className="flex items-center justify-between font-mono text-[11px]">
                          <span className="text-slate-200 font-semibold">{log.label}</span>
                          <span className="text-emerald-400">
                            {log.status} · {log.durationMs}ms
                          </span>
                        </div>
                        <p className="text-slate-300 mt-1 whitespace-pre-wrap">{log.output}</p>
                      </div>
                    ))}
                  </div>
                )
              ) : activeTab === "grid" ? (
                <AirflowRunGrid
                  dagId={activeDag.id}
                  nodes={activeDag.nodes}
                  history={runHistory}
                />
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded font-mono text-[11px] border ${
                          validation.valid
                            ? "bg-emerald-950/70 text-emerald-300 border-emerald-700"
                            : "bg-rose-950/70 text-rose-300 border-rose-700"
                        }`}
                      >
                        {validation.valid ? "SPEC VALID" : `INVALID (${validation.errors.length})`}
                      </span>
                      {validation.errors.map((err, i) => (
                        <span key={i} className="text-rose-400 text-[11px]">
                          {err}
                        </span>
                      ))}
                      {validation.warnings.map((warn, i) => (
                        <span key={i} className="text-amber-400 text-[11px]">
                          {warn}
                        </span>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => downloadJson("agent-manifest.json", compiled.manifest)}
                        className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 font-mono text-[11px]"
                      >
                        Download agent-manifest.json
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadJson(`${activeDag.id}.network.json`, compiled.network)
                        }
                        className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 font-mono text-[11px]"
                      >
                        Download {activeDag.id}.network.json
                      </button>
                    </div>
                  </div>
                  <pre className="font-mono text-[11px] text-slate-300 whitespace-pre-wrap">
                    {JSON.stringify(compiled, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {showByok && (
        <ByokModal
          config={byok}
          onSave={(next) => {
            setByok(next);
            saveByokConfig(next);
          }}
          onClose={() => setShowByok(false)}
        />
      )}
    </div>
  );
}
