import { useCallback, useEffect, useMemo, useState } from "react";
import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
} from "@xyflow/react";
import { DAG_TEMPLATES, type TemplatePreset } from "./data/templates";
import {
  compileDagToAgenticSpec,
  validateDagSpec,
  type CompiledNetworkJson,
} from "./compiler/specCompiler";
import { TopBar } from "./components/TopBar";
import { SidebarControls } from "./components/SidebarControls";
import { DagCanvas } from "./components/DagCanvas";
import { BottomDock } from "./components/BottomDock";
import { ByokModal } from "./components/ByokModal";
import { loadRunHistory, saveRunRecord, type DagRunRecord } from "./components/AirflowRunGrid";
import { loadByokConfig, saveByokConfig, type ByokConfig } from "./runtime/byok";
import {
  executeDagInBrowser,
  generateDagFromPrompt,
  type NodeRunLog,
} from "./runtime/browserRunner";
import type { AgentDagNode, AgentDagSpec, AgentNodeKind, NodeRunStatus } from "./types/dag";
import { layoutDagNodes } from "./utils/layoutDag";
import { buildStandaloneHtml } from "./utils/exportStandaloneHtml";

const WORKSPACE_STORAGE_KEY = "open_agentic_dag_workspace_v1";

function loadInitialDag(): AgentDagSpec {
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AgentDagSpec;
      if (parsed?.nodes?.length) return parsed;
    }
  } catch {
    // Ignore malformed workspace cache
  }
  return DAG_TEMPLATES[0];
}

export default function App() {
  const [activeDag, setActiveDag] = useState<AgentDagSpec>(loadInitialDag);
  const [dagKey, setDagKey] = useState(() => activeDag.id);
  const [layoutDir, setLayoutDir] = useState<"LR" | "TB">("LR");
  const [runInput, setRunInput] = useState(DAG_TEMPLATES[0].sampleInput);
  const [byok, setByok] = useState<ByokConfig>(() => loadByokConfig());
  const [showByok, setShowByok] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [logs, setLogs] = useState<NodeRunLog[]>([]);
  const [runHistory, setRunHistory] = useState<DagRunRecord[]>(() => loadRunHistory());
  const [activeTab, setActiveTab] = useState<"runs" | "grid" | "spec">("runs");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [watchMode, setWatchMode] = useState(false);
  const [undoStack, setUndoStack] = useState<AgentDagSpec[]>([]);
  const [redoStack, setRedoStack] = useState<AgentDagSpec[]>([]);

  const commitDag = useCallback((updater: (prev: AgentDagSpec) => AgentDagSpec) => {
    setActiveDag((prev) => {
      const next = updater(prev);
      setUndoStack((u) => [...u.slice(-19), prev]);
      setRedoStack([]);
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((u) => {
      if (u.length === 0) return u;
      const previous = u[u.length - 1];
      setActiveDag((curr) => {
        setRedoStack((r) => [...r, curr]);
        return previous;
      });
      return u.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0) return r;
      const next = r[r.length - 1];
      setActiveDag((curr) => {
        setUndoStack((u) => [...u, curr]);
        return next;
      });
      return r.slice(0, -1);
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        if (e.shiftKey) {
          e.preventDefault();
          handleRedo();
        } else {
          e.preventDefault();
          handleUndo();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleUndo, handleRedo]);

  useEffect(() => {
    try {
      localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(activeDag));
    } catch {
      // Ignore storage quota errors
    }
  }, [activeDag]);

  const selectedNode = useMemo(
    () => activeDag.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [activeDag.nodes, selectedNodeId]
  );

  const selectedEdge = useMemo(
    () => activeDag.edges.find((e) => e.id === selectedEdgeId) ?? null,
    [activeDag.edges, selectedEdgeId]
  );

  const compiled = useMemo(() => compileDagToAgenticSpec(activeDag), [activeDag]);
  const validation = useMemo(() => validateDagSpec(activeDag), [activeDag]);

  const flowNodes: Node[] = useMemo(
    () =>
      activeDag.nodes.map((n) => ({
        id: n.id,
        type: n.type,
        position: n.position,
        selected: n.id === selectedNodeId,
        data: n.data as unknown as Record<string, unknown>,
      })),
    [activeDag.nodes, selectedNodeId]
  );

  const flowEdges: Edge[] = useMemo(
    () =>
      activeDag.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        label: e.label,
        animated: isRunning,
        style: { stroke: "#db2777", strokeWidth: 2 },
        labelStyle: { fill: "#e4e4e7", fontSize: 10 },
      })),
    [activeDag.edges, isRunning]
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

  const handleSelectTemplate = (tpl: TemplatePreset) => {
    setActiveDag({
      ...tpl,
      nodes: layoutDagNodes(tpl.nodes, tpl.edges, layoutDir),
    });
    setDagKey(`${tpl.id}_${Date.now()}`);
    setRunInput(tpl.sampleInput);
    setSelectedNodeId(null);
    setLogs([]);
  };

  const handleGenerateDag = async (promptText: string) => {
    setIsGenerating(true);
    try {
      const next = await generateDagFromPrompt(promptText, byok);
      setActiveDag({
        ...next,
        nodes: layoutDagNodes(next.nodes, next.edges, layoutDir),
      });
      setDagKey(`gen_${Date.now()}`);
      setRunInput(promptText);
      setSelectedNodeId(null);
      setLogs([]);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAddPeerSite = (url: string) => {
    const id = `peer_${Date.now().toString().slice(-4)}`;
    const newNode: AgentDagNode = {
      id,
      type: "peer_agentic_site",
      position: { x: 0, y: 0 },
      data: {
        label: "Imported Peer Site",
        kind: "peer_agentic_site",
        peerManifestUrl: url,
        instructions: `Query peer agentic site at ${url}`,
        status: "idle",
      },
    };
    const lastNode = activeDag.nodes[activeDag.nodes.length - 1];
    const nextNodes = [...activeDag.nodes, newNode];
    const nextEdges = lastNode
      ? [...activeDag.edges, { id: `e_${id}`, source: lastNode.id, target: id, label: "peer-call" }]
      : activeDag.edges;

    setActiveDag({
      ...activeDag,
      nodes: layoutDagNodes(nextNodes, nextEdges, layoutDir),
      edges: nextEdges,
    });
    setSelectedNodeId(id);
  };

  const handleAddNode = useCallback(
    (
      kind: AgentNodeKind = "causal_agent",
      label = "New Agent Node",
      position?: { x: number; y: number }
    ) => {
      const id = `${kind}_${Date.now().toString().slice(-4)}`;
      const newNode: AgentDagNode = {
        id,
        type: kind,
        position: position ?? { x: 120, y: 120 },
        data: {
          label,
          kind,
          instructions: `Configure ${label} instructions.`,
          status: "idle",
          ...(kind === "peer_agentic_site" ? { peerManifestUrl: "/agent-manifest.json" } : {}),
        },
      };
      commitDag((prev) => ({
        ...prev,
        nodes: position
          ? [...prev.nodes, newNode]
          : layoutDagNodes([...prev.nodes, newNode], prev.edges, layoutDir),
      }));
      setSelectedNodeId(id);
    },
    [layoutDir, commitDag]
  );

  const handleDuplicateNode = (node: AgentDagNode) => {
    const id = `${node.data.kind}_${Date.now().toString().slice(-4)}`;
    const copy: AgentDagNode = {
      ...node,
      id,
      position: { x: node.position.x + 40, y: node.position.y + 40 },
      data: { ...node.data, label: `${node.data.label} (Copy)`, status: "idle" },
    };
    commitDag((prev) => ({ ...prev, nodes: [...prev.nodes, copy] }));
    setSelectedNodeId(id);
  };

  const handleAutoLayout = () => {
    setActiveDag((prev) => ({
      ...prev,
      nodes: layoutDagNodes(prev.nodes, prev.edges, layoutDir),
    }));
  };

  const handleToggleLayoutDir = () => {
    const nextDir = layoutDir === "LR" ? "TB" : "LR";
    setLayoutDir(nextDir);
    setActiveDag((prev) => ({
      ...prev,
      nodes: layoutDagNodes(prev.nodes, prev.edges, nextDir),
    }));
  };

  const handleResetStatus = () => {
    setActiveDag((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => ({
        ...n,
        data: { ...n.data, status: "idle", lastOutput: undefined },
      })),
    }));
    setLogs([]);
  };

  const handleImportBundle = (jsonText: string) => {
    try {
      const parsed = JSON.parse(jsonText) as
        | CompiledNetworkJson
        | { network?: CompiledNetworkJson };
      const net = "network" in parsed && parsed.network ? parsed.network : (parsed as CompiledNetworkJson);
      if (!net?.agents) return;

      const nodes: AgentDagNode[] = Object.entries(net.agents).map(([id, agent]) => {
        const kind = (agent.kind as AgentNodeKind) || "causal_agent";
        return {
          id,
          type: kind,
          position: { x: 0, y: 0 },
          data: {
            label: id.replace(/_/g, " "),
            kind,
            instructions: agent.instructions,
            peerManifestUrl: agent.peer_manifest_url,
            status: "idle",
          },
        };
      });
      const edges = Object.entries(net.agents).flatMap(([source, agent]) =>
        (agent.downstream ?? []).map((target, idx) => ({
          id: `imp_${source}_${target}_${idx}`,
          source,
          target,
        }))
      );

      setActiveDag({
        id: net.id || `imported_${Date.now()}`,
        name: net.name || "Imported Network",
        description: net.description || "Imported from Open Agentic Web JSON",
        nodes: layoutDagNodes(nodes, edges, layoutDir),
        edges,
      });
      setDagKey(`imp_${Date.now()}`);
      setSelectedNodeId(null);
      setLogs([]);
    } catch {
      // Ignore invalid JSON imports
    }
  };

  const handleRun = useCallback(async () => {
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
      setRunHistory(
        saveRunRecord({
          runId: `run_${Date.now()}`,
          dagId: activeDag.id,
          timestamp: new Date().toLocaleTimeString(),
          totalMs: Math.round(performance.now() - start),
          logs: runLogs,
        })
      );
    } finally {
      setIsRunning(false);
    }
  }, [activeDag, runInput, byok]);

  useEffect(() => {
    if (!watchMode) return;
    const timer = window.setInterval(() => {
      if (!isRunning) {
        void handleRun();
      }
    }, 30000);
    return () => window.clearInterval(timer);
  }, [watchMode, isRunning, handleRun]);

  const downloadFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadJson = (filename: string, payload: unknown) => {
    downloadFile(filename, JSON.stringify(payload, null, 2), "application/json");
  };

  const handleDownloadHtml = () => {
    const html = buildStandaloneHtml(compiled.manifest, compiled.network);
    downloadFile(`${activeDag.id}.index.html`, html, "text/html");
  };

  return (
    <div className="h-screen flex flex-col bg-[#121215] text-zinc-100">
      <TopBar
        byok={byok}
        isRunning={isRunning}
        watchMode={watchMode}
        onToggleWatch={() => setWatchMode((w) => !w)}
        onExportBundle={() => downloadJson(`${activeDag.id}.agentic-bundle.json`, compiled)}
        onOpenByok={() => setShowByok(true)}
        onRun={handleRun}
      />

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
        <SidebarControls
          templates={DAG_TEMPLATES}
          activeDagId={activeDag.id}
          isGenerating={isGenerating}
          onSelectTemplate={handleSelectTemplate}
          onGenerateDag={handleGenerateDag}
          onAddPeerSite={handleAddPeerSite}
          onImportBundle={handleImportBundle}
        />

        <section className="lg:col-span-9 flex flex-col min-h-0">
          <DagCanvas
            dagKey={dagKey}
            flowNodes={flowNodes}
            flowEdges={flowEdges}
            runInput={runInput}
            selectedNode={selectedNode}
            selectedEdge={selectedEdge}
            layoutDir={layoutDir}
            canUndo={undoStack.length > 0}
            canRedo={redoStack.length > 0}
            onRunInputChange={setRunInput}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onSelectNode={setSelectedNodeId}
            onSelectEdge={setSelectedEdgeId}
            onUpdateEdgeLabel={(edgeId, label) =>
              commitDag((prev) => ({
                ...prev,
                edges: prev.edges.map((e) => (e.id === edgeId ? { ...e, label } : e)),
              }))
            }
            onDeleteEdge={(edgeId) => {
              commitDag((prev) => ({
                ...prev,
                edges: prev.edges.filter((e) => e.id !== edgeId),
              }));
              setSelectedEdgeId(null);
            }}
            onAddNode={handleAddNode}
            onDuplicateNode={handleDuplicateNode}
            onAutoLayout={handleAutoLayout}
            onToggleLayoutDir={handleToggleLayoutDir}
            onResetStatus={handleResetStatus}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onUpdateNode={(updated) =>
              commitDag((prev) => ({
                ...prev,
                nodes: prev.nodes.map((n) => (n.id === updated.id ? updated : n)),
              }))
            }
            onDeleteNode={(nodeId) => {
              commitDag((prev) => ({
                ...prev,
                nodes: prev.nodes.filter((n) => n.id !== nodeId),
                edges: prev.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
              }));
              setSelectedNodeId(null);
            }}
          />

          <BottomDock
            dagId={activeDag.id}
            nodes={activeDag.nodes}
            logs={logs}
            runHistory={runHistory}
            isRunning={isRunning}
            validation={validation}
            compiled={compiled}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            onDownloadJson={downloadJson}
            onDownloadHtml={handleDownloadHtml}
          />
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
