import { useCallback, useState, type DragEvent } from "react";
import {
  Background,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
} from "@xyflow/react";
import { ArrowDownUp, LayoutGrid, Map as MapIcon, Plus, Redo2, RotateCcw, Trash2, Undo2 } from "lucide-react";
import { AgentNodeCard } from "./AgentNodeCard";
import { NodeInspectorPanel } from "./NodeInspectorPanel";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import type { AgentDagEdge, AgentDagNode, AgentNodeKind } from "../types/dag";

const NODE_TYPES = {
  trigger: AgentNodeCard,
  data_fetch: AgentNodeCard,
  peer_agentic_site: AgentNodeCard,
  causal_agent: AgentNodeCard,
  loop: AgentNodeCard,
  gate: AgentNodeCard,
  output: AgentNodeCard,
};

interface DagCanvasProps {
  dagKey: string;
  flowNodes: Node[];
  flowEdges: Edge[];
  runInput: string;
  selectedNode: AgentDagNode | null;
  selectedEdge: AgentDagEdge | null;
  layoutDir: "LR" | "TB";
  canUndo: boolean;
  canRedo: boolean;
  onRunInputChange: (val: string) => void;
  onNodesChange: (changes: NodeChange[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  onConnect: (connection: Connection) => void;
  onSelectNode: (nodeId: string | null) => void;
  onSelectEdge: (edgeId: string | null) => void;
  onUpdateEdgeLabel: (edgeId: string, label: string) => void;
  onDeleteEdge: (edgeId: string) => void;
  onAddNode: (kind?: AgentNodeKind, label?: string, position?: { x: number; y: number }) => void;
  onDuplicateNode: (node: AgentDagNode) => void;
  onAutoLayout: () => void;
  onToggleLayoutDir: () => void;
  onResetStatus: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onUpdateNode: (updated: AgentDagNode) => void;
  onDeleteNode: (nodeId: string) => void;
}

function DagCanvasInner({
  dagKey,
  flowNodes,
  flowEdges,
  runInput,
  selectedNode,
  selectedEdge,
  layoutDir,
  canUndo,
  canRedo,
  onRunInputChange,
  onNodesChange,
  onEdgesChange,
  onConnect,
  onSelectNode,
  onSelectEdge,
  onUpdateEdgeLabel,
  onDeleteEdge,
  onAddNode,
  onDuplicateNode,
  onAutoLayout,
  onToggleLayoutDir,
  onResetStatus,
  onUndo,
  onRedo,
  onUpdateNode,
  onDeleteNode,
}: DagCanvasProps) {
  const [showMiniMap, setShowMiniMap] = useState(false);
  const { screenToFlowPosition } = useReactFlow();

  const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }, []);

  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      const kind = event.dataTransfer.getData("application/agent-node-kind") as AgentNodeKind;
      const label = event.dataTransfer.getData("application/agent-node-label");
      if (!kind) return;

      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });
      onAddNode(kind, label || undefined, position);
    },
    [screenToFlowPosition, onAddNode]
  );

  return (
    <div className="flex-1 min-h-0 min-w-0 flex flex-col">
      <div className="px-3 sm:px-4 py-2 border-b-2 border-zinc-700 bg-[#18181b] flex items-center gap-2 sm:gap-3">
        <span className="text-[11px] font-semibold text-lime-400 shrink-0">Run Input</span>
        <Input
          value={runInput}
          onChange={(e) => onRunInputChange(e.target.value)}
          placeholder="Enter event, tickers, or resource requirements for this run..."
          className="h-7 text-xs bg-[#121215] min-w-0 flex-1"
        />
      </div>

      <div className="relative flex-1 min-h-[clamp(96px,24dvh,240px)] flex min-w-0 bg-[#121215]">
        <div className="flex-1 min-w-0 min-h-0" onDragOver={handleDragOver} onDrop={handleDrop}>
          <ReactFlow
            key={dagKey}
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={NODE_TYPES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_, node) => {
              onSelectEdge(null);
              onSelectNode(node.id);
            }}
            onEdgeClick={(_, edge) => {
              onSelectNode(null);
              onSelectEdge(edge.id);
            }}
            onPaneClick={() => {
              onSelectNode(null);
              onSelectEdge(null);
            }}
            snapToGrid
            snapGrid={[16, 16]}
            deleteKeyCode={["Backspace", "Delete"]}
            fitView
            fitViewOptions={{ padding: 0.28 }}
            colorMode="dark"
          >
            <Background gap={16} color="#27272a" />
            <Controls position="bottom-left" />
            {showMiniMap && (
              <MiniMap
                position="bottom-right"
                style={{ width: 136, height: 84 }}
                nodeColor="#a3e635"
                maskColor="rgba(18, 18, 21, 0.8)"
              />
            )}
            <Panel
              position="top-right"
              className="!m-2 sm:!m-3 flex max-w-[calc(100%-1rem)] sm:max-w-[calc(100%-1.5rem)] flex-wrap justify-end gap-1 sm:gap-1.5"
            >
              <Button
                variant="secondary"
                size="sm"
                className="px-2 sm:px-2.5"
                disabled={!canUndo}
                onClick={onUndo}
                title="Undo (Ctrl+Z)"
                aria-label="Undo"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="px-2 sm:px-2.5"
                disabled={!canRedo}
                onClick={onRedo}
                title="Redo (Ctrl+Shift+Z)"
                aria-label="Redo"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="px-2 sm:px-2.5"
                onClick={() => onAddNode()}
                title="Add Node"
                aria-label="Add Node"
              >
                <Plus className="w-3.5 h-3.5 text-lime-400" />
                <span className="hidden sm:inline">Add Node</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="px-2 sm:px-2.5"
                onClick={onAutoLayout}
                title="Auto-Layout"
                aria-label="Auto-Layout"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-purple-400" />
                <span className="hidden md:inline">Auto-Layout</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="px-2 sm:px-2.5"
                onClick={onToggleLayoutDir}
                title="Switch Horizontal / Vertical layout"
              >
                <ArrowDownUp className="w-3.5 h-3.5 text-fuchsia-400" />
                {layoutDir}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="px-2 sm:px-2.5"
                onClick={onResetStatus}
                title="Reset node run statuses"
                aria-label="Reset node run statuses"
              >
                <RotateCcw className="w-3.5 h-3.5 text-zinc-300" />
              </Button>
              <Button
                variant={showMiniMap ? "purple" : "secondary"}
                size="sm"
                className="px-2 sm:px-2.5"
                onClick={() => setShowMiniMap((v) => !v)}
                title="Toggle MiniMap"
                aria-label="Toggle MiniMap"
              >
                <MapIcon className="w-3.5 h-3.5" />
              </Button>
            </Panel>
            {selectedEdge && (
              <Panel
                position="bottom-center"
                className="flex max-w-[calc(100%-1rem)] flex-wrap items-center justify-center gap-2 rounded-sm border-2 border-fuchsia-500 bg-[#1A1A1E] px-2.5 sm:px-3 py-1.5 shadow-[3px_3px_0px_#09090b]"
              >
                <span className="text-[11px] font-semibold text-fuchsia-300">Edge Label</span>
                <Input
                  value={selectedEdge.label ?? ""}
                  onChange={(e) => onUpdateEdgeLabel(selectedEdge.id, e.target.value)}
                  placeholder="e.g. 1st-order"
                  className="h-7 w-28 sm:w-40 text-xs"
                />
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => onDeleteEdge(selectedEdge.id)}
                  title="Delete edge"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </Panel>
            )}
          </ReactFlow>
        </div>

        {selectedNode && (
          <NodeInspectorPanel
            node={selectedNode}
            onChange={onUpdateNode}
            onDuplicate={onDuplicateNode}
            onDelete={onDeleteNode}
            onClose={() => onSelectNode(null)}
          />
        )}
      </div>
    </div>
  );
}

export function DagCanvas(props: DagCanvasProps) {
  return (
    <ReactFlowProvider>
      <DagCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
