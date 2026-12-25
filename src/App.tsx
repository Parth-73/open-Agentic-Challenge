import { useCallback, useMemo, useState } from "react";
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
import { compileDagToAgenticSpec, validateDagSpec } from "./compiler/specCompiler";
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
import type { AgentDagSpec, NodeRunStatus } from "./types/dag";
import { layoutDagNodes } from "./utils/layoutDag";

export default function App() {
  const [activeDag, setActiveDag] = useState<AgentDagSpec>(DAG_TEMPLATES[0]);
  const [dagKey, setDagKey] = useState(DAG_TEMPLATES[0].id);
  const [runInput, setRunInput] = useState(DAG_TEMPLATES[0].sampleInput);
  const [byok, setByok] = useState<ByokConfig>(() => loadByokConfig());
  const [showByok, setShowByok] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [logs, setLogs] = useState<NodeRunLog[]>([]);
  const [runHistory, setRunHistory] = useState<DagRunRecord[]>(() => loadRunHistory());
  const [activeTab, setActiveTab] = useState<"runs" | "grid" | "spec">("runs");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const selectedNode = useMemo(
    () => activeDag.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [activeDag.nodes, selectedNodeId]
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
    setActiveDag(tpl);
    setDagKey(`${tpl.id}_${Date.now()}`);
    setRunInput(tpl.sampleInput);
    setSelectedNodeId(null);
    setLogs([]);
  };

  const handleGenerateDag = async (promptText: string) => {
    setIsGenerating(true);
    try {
      const next = await generateDagFromPrompt(promptText, byok);
      setActiveDag(next);
      setDagKey(`gen_${Date.now()}`);
      setRunInput(promptText);
      setSelectedNodeId(null);
      setLogs([]);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAddPeerSite = (url: string) => {
    const id = `peer_${activeDag.nodes.length + 1}`;
    const newNode = {
      id,
      type: "peer_agentic_site" as const,
      position: { x: 0, y: 0 },
      data: {
        label: "Imported Peer Site",
        kind: "peer_agentic_site" as const,
        peerManifestUrl: url,
        instructions: `Query peer agentic site at ${url}`,
        status: "idle" as const,
      },
    };
    const lastNode = activeDag.nodes[activeDag.nodes.length - 1];
    const nextNodes = [...activeDag.nodes, newNode];
    const nextEdges = lastNode
      ? [...activeDag.edges, { id: `e_${id}`, source: lastNode.id, target: id, label: "peer-call" }]
      : activeDag.edges;

    setActiveDag({
      ...activeDag,
      nodes: layoutDagNodes(nextNodes, nextEdges),
      edges: nextEdges,
    });
  };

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

  return (
    <div className="h-screen flex flex-col bg-[#121215] text-zinc-100">
      <TopBar
        byok={byok}
        isRunning={isRunning}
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
        />

        <section className="lg:col-span-9 flex flex-col min-h-0">
          <DagCanvas
            dagKey={dagKey}
            flowNodes={flowNodes}
            flowEdges={flowEdges}
            runInput={runInput}
            selectedNode={selectedNode}
            onRunInputChange={setRunInput}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onSelectNode={setSelectedNodeId}
            onAddNode={handleAddNode}
            onAutoLayout={handleAutoLayout}
            onUpdateNode={(updated) =>
              setActiveDag((prev) => ({
                ...prev,
                nodes: prev.nodes.map((n) => (n.id === updated.id ? updated : n)),
              }))
            }
            onDeleteNode={(nodeId) => {
              setActiveDag((prev) => ({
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
