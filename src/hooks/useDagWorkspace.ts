import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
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
import { DAG_TEMPLATES, type TemplatePreset } from "../data/templates";
import { compileDagToAgenticSpec, validateDagSpec } from "../compiler/specCompiler";
import { analyzeDag } from "../compiler/diagnostics";
import { parseNetworkJson } from "../compiler/parseDag";
import { dagHistoryReducer } from "../state/dagHistory";
import {
  loadRunHistory,
  persistRunHistory,
  saveRunRecord,
  type DagRunRecord,
} from "../utils/runHistory";
import { importRunHistoryInto } from "../utils/runHistoryBundle";
import { loadByokConfig, saveByokConfig, type ByokConfig } from "../runtime/byok";
import {
  executeDagInBrowser,
  generateDagFromPrompt,
  type NodeRunLog,
} from "../runtime/browserRunner";
import type { AgentDagNode, AgentDagSpec, AgentNodeKind, NodeRunStatus } from "../types/dag";
import { layoutDagNodes } from "../utils/layoutDag";
import { buildStandaloneHtml } from "../utils/exportStandaloneHtml";
import { makeUniqueId } from "../utils/ids";
import {
  loadWorkspace,
  parseWorkspaceSnapshot,
  saveWorkspace,
  serializeWorkspaceSnapshot,
  type LayoutDir,
} from "../utils/workspaceStorage";
import { canConnectDag } from "../utils/dagEdges";
import { networkToDagSpec, type NetworkDagInput } from "../utils/networkToDag";
import { buildShareUrl, decodeShareFromHash } from "../utils/shareLink";

const WATCH_INTERVAL_MS = 30_000;

function loadInitialWorkspace(): { dag: AgentDagSpec; layoutDir: LayoutDir; runInput: string } {
  if (typeof location !== "undefined") {
    const shared = decodeShareFromHash(location.hash);
    if (shared) {
      return { dag: shared.dag, layoutDir: shared.layoutDir, runInput: shared.runInput };
    }
  }
  const storage = typeof localStorage !== "undefined" ? localStorage : undefined;
  const loaded = loadWorkspace(storage);
  return {
    dag: loaded.dag ?? DAG_TEMPLATES[0],
    layoutDir: loaded.layoutDir,
    runInput: loaded.runInput ?? DAG_TEMPLATES[0].sampleInput,
  };
}

export function useDagWorkspace() {
  const [initialWorkspace] = useState(loadInitialWorkspace);
  const [history, dispatch] = useReducer(dagHistoryReducer, undefined, () => ({
    present: initialWorkspace.dag,
    past: [],
    future: [],
  }));
  const activeDag = history.present;
  const [dagKey, setDagKey] = useState(() => initialWorkspace.dag.id);
  const [layoutDir, setLayoutDir] = useState<LayoutDir>(initialWorkspace.layoutDir);
  const [runInput, setRunInput] = useState(initialWorkspace.runInput);
  const [byok, setByok] = useState<ByokConfig>(() => loadByokConfig());
  const [isRunning, setIsRunning] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [logs, setLogs] = useState<NodeRunLog[]>([]);
  const [runHistory, setRunHistory] = useState<DagRunRecord[]>(() => loadRunHistory());
  const [activeTab, setActiveTab] = useState<
    "runs" | "grid" | "spec" | "diagnostics"
  >("runs");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [watchMode, setWatchMode] = useState(false);
  const runAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const storage = typeof localStorage !== "undefined" ? localStorage : undefined;
    saveWorkspace(storage, activeDag, layoutDir, runInput);
  }, [activeDag, layoutDir, runInput]);

  useEffect(() => {
    // A shared link is imported once; strip the hash so refreshes do not
    // overwrite subsequent local edits with the original shared snapshot.
    if (
      typeof window !== "undefined" &&
      typeof location !== "undefined" &&
      location.hash.startsWith("#ws=")
    ) {
      window.history.replaceState(null, "", `${location.pathname}${location.search}`);
    }
  }, []);

  const commitDag = useCallback((updater: (prev: AgentDagSpec) => AgentDagSpec) => {
    dispatch({ type: "commit", updater });
  }, []);

  const replaceDag = useCallback(
    (updater: AgentDagSpec | ((prev: AgentDagSpec) => AgentDagSpec)) => {
      if (typeof updater === "function") {
        dispatch({ type: "update", updater });
      } else {
        dispatch({ type: "replace", dag: updater });
      }
    },
    []
  );

  const handleUndo = useCallback(() => dispatch({ type: "undo" }), []);
  const handleRedo = useCallback(() => dispatch({ type: "redo" }), []);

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
  const diagnostics = useMemo(() => analyzeDag(activeDag), [activeDag]);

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
    replaceDag((prev) => {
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
    replaceDag((prev) => {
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
    replaceDag((prev) => {
      if (!canConnectDag(prev.edges, connection)) return prev;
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
    replaceDag({ ...tpl, nodes: layoutDagNodes(tpl.nodes, tpl.edges, layoutDir) });
    setDagKey(`${tpl.id}_${Date.now()}`);
    setRunInput(tpl.sampleInput);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setLogs([]);
  };

  const handleGenerateDag = async (promptText: string) => {
    setIsGenerating(true);
    try {
      const next = await generateDagFromPrompt(promptText, byok);
      replaceDag({ ...next, nodes: layoutDagNodes(next.nodes, next.edges, layoutDir) });
      setDagKey(`gen_${Date.now()}`);
      setRunInput(promptText);
      setSelectedNodeId(null);
      setLogs([]);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAddPeerSite = (url: string) => {
    const id = makeUniqueId("peer", activeDag.nodes.map((n) => n.id));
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

    commitDag((prev) => ({
      ...prev,
      nodes: layoutDagNodes(nextNodes, nextEdges, layoutDir),
      edges: nextEdges,
    }));
    setSelectedNodeId(id);
  };

  const handleAddNode = useCallback(
    (
      kind: AgentNodeKind = "causal_agent",
      label = "New Agent Node",
      position?: { x: number; y: number }
    ) => {
      const id = makeUniqueId(kind, activeDag.nodes.map((n) => n.id));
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
    [layoutDir, commitDag, activeDag.nodes]
  );

  const handleDuplicateNode = (node: AgentDagNode) => {
    const id = makeUniqueId(node.data.kind, activeDag.nodes.map((n) => n.id));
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
    replaceDag((prev) => ({
      ...prev,
      nodes: layoutDagNodes(prev.nodes, prev.edges, layoutDir),
    }));
  };

  const handleToggleLayoutDir = () => {
    const nextDir = layoutDir === "LR" ? "TB" : "LR";
    setLayoutDir(nextDir);
    replaceDag((prev) => ({
      ...prev,
      nodes: layoutDagNodes(prev.nodes, prev.edges, nextDir),
    }));
    setDagKey(`${activeDag.id}_${nextDir}_${Date.now()}`);
  };

  const handleResetStatus = () => {
    replaceDag((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => ({
        ...n,
        data: { ...n.data, status: "idle", lastOutput: undefined },
      })),
    }));
    setLogs([]);
  };

  const handleImportNetwork = useCallback(
    (network: NetworkDagInput): boolean => {
      try {
        const dag = networkToDagSpec(network);
        if (dag.nodes.length === 0) return false;
        replaceDag({ ...dag, nodes: layoutDagNodes(dag.nodes, dag.edges, layoutDir) });
        setDagKey(`imp_${Date.now()}`);
        setSelectedNodeId(null);
        setLogs([]);
        setRunInput(dag.description);
        return true;
      } catch {
        return false;
      }
    },
    [layoutDir, replaceDag]
  );

  const handleImportBundle = useCallback(
    (
      jsonText: string
    ): {
      ok: boolean;
      kind?: "workspace" | "network";
      name?: string;
      error?: string;
    } => {
      const snapshot = parseWorkspaceSnapshot(jsonText);
      if (snapshot?.dag) {
        const dag = snapshot.dag;
        replaceDag(dag);
        setLayoutDir(snapshot.layoutDir);
        setDagKey(`ws_${Date.now()}`);
        setRunInput(snapshot.runInput ?? dag.description);
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
        setLogs([]);
        return { ok: true, kind: "workspace", name: dag.name };
      }
      try {
        const net = parseNetworkJson(jsonText);
        if (!net) {
          return {
            ok: false,
            error: "not a valid network bundle or workspace snapshot",
          };
        }
        const imported = handleImportNetwork(net);
        return imported
          ? { ok: true, kind: "network", name: net.name ?? net.id }
          : { ok: false, error: "network contains no usable agents" };
      } catch {
        return { ok: false, error: "could not parse imported JSON" };
      }
    },
    [handleImportNetwork, replaceDag]
  );

  const handleRun = useCallback(async () => {
    if (runAbortRef.current) return;
    const controller = new AbortController();
    runAbortRef.current = controller;
    setIsRunning(true);
    setLogs([]);
    setActiveTab("runs");

    const updateNodeStatus = (nodeId: string, status: NodeRunStatus, output?: string) => {
      replaceDag((prev) => ({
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
      const lastLiveFlush = new Map<string, number>();
      const runLogs = await executeDagInBrowser(activeDag, runInput, byok, updateNodeStatus, {
        signal: controller.signal,
        onToken: (nodeId, _delta, accumulated) => {
          const now = performance.now();
          const last = lastLiveFlush.get(nodeId) ?? 0;
          if (now - last < 100) return;
          lastLiveFlush.set(nodeId, now);
          updateNodeStatus(nodeId, "running", `… ${accumulated}`);
        },
      });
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
      if (runAbortRef.current === controller) runAbortRef.current = null;
      setIsRunning(false);
    }
  }, [activeDag, runInput, byok]);

  const handleCancelRun = useCallback(() => {
    runAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    return () => {
      runAbortRef.current?.abort();
      runAbortRef.current = null;
    };
  }, []);

  const handleRunRef = useRef(handleRun);
  handleRunRef.current = handleRun;

  useEffect(() => {
    if (!watchMode) return;
    // Run immediately when watch mode is enabled, then on a steady interval.
    // handleRun guards against overlapping runs via runAbortRef.
    void handleRunRef.current();
    const timer = window.setInterval(() => {
      void handleRunRef.current();
    }, WATCH_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [watchMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        void handleRunRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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

  const downloadText = (filename: string, content: string, mime: string) => {
    downloadFile(filename, content, mime);
  };

  const handleDownloadHtml = () => {
    const html = buildStandaloneHtml(compiled.manifest, compiled.network);
    downloadFile(`${activeDag.id}.index.html`, html, "text/html");
  };

  const handleExportWorkspace = useCallback(() => {
    try {
      const snapshot = JSON.parse(
        serializeWorkspaceSnapshot(activeDag, layoutDir, runInput)
      );
      downloadJson(`${activeDag.id}.workspace.json`, snapshot);
    } catch {
      // Serialization only fails if the DAG contains cyclic runtime state.
    }
  }, [activeDag, layoutDir, runInput]);

  const handleShare = useCallback(async (): Promise<boolean> => {
    try {
      const base =
        typeof location !== "undefined" && location.href
          ? location.href
          : "http://localhost/";
      const url = buildShareUrl(base, { dag: activeDag, layoutDir, runInput });
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [activeDag, layoutDir, runInput]);

  const handleImportRunHistory = useCallback(
    (
      jsonText: string
    ): { ok: boolean; added?: number; skipped?: number; error?: string } => {
      const result = importRunHistoryInto(runHistory, jsonText);
      if (!result.ok) return result;
      persistRunHistory(result.runs);
      setRunHistory(result.runs);
      return { ok: true, added: result.added, skipped: result.skipped };
    },
    [runHistory]
  );

  const updateByok = (next: ByokConfig) => {
    setByok(next);
    saveByokConfig(next);
  };

  return {
    activeDag,
    dagKey,
    layoutDir,
    runInput,
    setRunInput,
    byok,
    updateByok,
    isRunning,
    isGenerating,
    logs,
    runHistory,
    activeTab,
    setActiveTab,
    selectedNode,
    selectedEdge,
    setSelectedNodeId,
    setSelectedEdgeId,
    watchMode,
    toggleWatchMode: () => setWatchMode((w) => !w),
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    handleUndo,
    handleRedo,
    compiled,
    validation,
    diagnostics,
    flowNodes,
    flowEdges,
    onNodesChange,
    onEdgesChange,
    onConnect,
    handleSelectTemplate,
    handleGenerateDag,
    handleAddPeerSite,
    handleAddNode,
    handleDuplicateNode,
    handleAutoLayout,
    handleToggleLayoutDir,
    handleResetStatus,
    handleImportBundle,
    handleImportNetwork,
    handleRun,
    handleCancelRun,
    downloadJson,
    downloadText,
    handleDownloadHtml,
    handleExportWorkspace,
    handleImportRunHistory,
    handleShare,
    updateNode: (updated: AgentDagNode) =>
      commitDag((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => (n.id === updated.id ? updated : n)),
      })),
    deleteNode: (nodeId: string) => {
      commitDag((prev) => ({
        ...prev,
        nodes: prev.nodes.filter((n) => n.id !== nodeId),
        edges: prev.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
      }));
      setSelectedNodeId(null);
    },
    updateEdgeLabel: (edgeId: string, label: string) =>
      commitDag((prev) => ({
        ...prev,
        edges: prev.edges.map((e) => (e.id === edgeId ? { ...e, label } : e)),
      })),
    deleteEdge: (edgeId: string) => {
      commitDag((prev) => ({
        ...prev,
        edges: prev.edges.filter((e) => e.id !== edgeId),
      }));
      setSelectedEdgeId(null);
    },
  };
}
