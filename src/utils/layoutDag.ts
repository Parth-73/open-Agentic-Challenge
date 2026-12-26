import dagre from "dagre";
import type { AgentDagEdge, AgentDagNode } from "../types/dag";

const NODE_WIDTH = 240;
const NODE_HEIGHT = 96;

/**
 * Deterministically computes (x, y) coordinates for DAG nodes using dagre
 * so the LLM or template author never has to specify pixel positions.
 */
export function layoutDagNodes(
  nodes: AgentDagNode[],
  edges: AgentDagEdge[],
  direction: "LR" | "TB" = "LR"
): AgentDagNode[] {
  const graph = new dagre.graphlib.Graph();
  graph.setDefaultEdgeLabel(() => ({}));
  graph.setGraph({ rankdir: direction, nodesep: 48, ranksep: 90 });

  for (const node of nodes) {
    graph.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }
  for (const edge of edges) {
    graph.setEdge(edge.source, edge.target);
  }

  dagre.layout(graph);

  return nodes.map((node) => {
    const pos = graph.node(node.id);
    return {
      ...node,
      position: {
        x: (pos?.x ?? 0) - NODE_WIDTH / 2,
        y: (pos?.y ?? 0) - NODE_HEIGHT / 2,
      },
    };
  });
}
