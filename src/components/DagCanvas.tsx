import { useState } from "react";
import {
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
import { LayoutGrid, Map as MapIcon, Plus } from "lucide-react";
import { AgentNodeCard } from "./AgentNodeCard";
import { NodeInspectorPanel } from "./NodeInspectorPanel";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import type { AgentDagNode } from "../types/dag";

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
  onRunInputChange: (val: string) => void;
  onNodesChange: (changes: NodeChange[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  onConnect: (connection: Connection) => void;
  onSelectNode: (nodeId: string | null) => void;
  onAddNode: () => void;
  onAutoLayout: () => void;
  onUpdateNode: (updated: AgentDagNode) => void;
  onDeleteNode: (nodeId: string) => void;
}

export function DagCanvas({
  dagKey,
  flowNodes,
  flowEdges,
  runInput,
  selectedNode,
  onRunInputChange,
  onNodesChange,
  onEdgesChange,
  onConnect,
  onSelectNode,
  onAddNode,
  onAutoLayout,
  onUpdateNode,
  onDeleteNode,
}: DagCanvasProps) {
  const [showMiniMap, setShowMiniMap] = useState(false);

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Sleek Run Input Bar so it is always visible and never clipped */}
      <div className="px-4 py-2 border-b border-slate-800 bg-[#0E131B] flex items-center gap-3">
        <span className="text-[11px] font-medium text-slate-400 shrink-0">Run Input</span>
        <Input
          value={runInput}
          onChange={(e) => onRunInputChange(e.target.value)}
          placeholder="Enter event, tickers, or resource requirements for this run..."
          className="h-7 text-xs bg-[#0B0F14]"
        />
      </div>

      <div className="flex-1 min-h-[280px] flex min-w-0">
        <div className="flex-1 min-w-0">
          <ReactFlow
            key={dagKey}
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={NODE_TYPES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_, node) => onSelectNode(node.id)}
            onPaneClick={() => onSelectNode(null)}
            fitView
            fitViewOptions={{ padding: 0.28 }}
            colorMode="dark"
          >
            <Background gap={22} color="#1e293b" />
            <Controls position="bottom-left" />
            {showMiniMap && (
              <MiniMap
                position="bottom-right"
                style={{ width: 136, height: 84 }}
                nodeColor="#0ea5e9"
                maskColor="rgba(11, 15, 20, 0.75)"
              />
            )}
            <Panel position="top-right" className="flex gap-1.5">
              <Button variant="secondary" size="sm" onClick={onAddNode}>
                <Plus className="w-3.5 h-3.5" />
                Add Node
              </Button>
              <Button variant="secondary" size="sm" onClick={onAutoLayout}>
                <LayoutGrid className="w-3.5 h-3.5" />
                Auto-Layout
              </Button>
              <Button
                variant={showMiniMap ? "default" : "secondary"}
                size="sm"
                onClick={() => setShowMiniMap((v) => !v)}
                title="Toggle MiniMap"
              >
                <MapIcon className="w-3.5 h-3.5" />
              </Button>
            </Panel>
          </ReactFlow>
        </div>

        {selectedNode && (
          <NodeInspectorPanel
            node={selectedNode}
            onChange={onUpdateNode}
            onDelete={onDeleteNode}
            onClose={() => onSelectNode(null)}
          />
        )}
      </div>
    </div>
  );
}
