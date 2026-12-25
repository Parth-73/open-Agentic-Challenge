import { describe, expect, it } from "vitest";
import { layoutDagNodes } from "../layoutDag";
import type { AgentDagEdge, AgentDagNode } from "../../types/dag";

const SAMPLE_NODES: AgentDagNode[] = [
  {
    id: "a",
    type: "trigger",
    position: { x: 0, y: 0 },
    data: { label: "A", kind: "trigger", status: "idle" },
  },
  {
    id: "b",
    type: "output",
    position: { x: 0, y: 0 },
    data: { label: "B", kind: "output", status: "idle" },
  },
];

const SAMPLE_EDGES: AgentDagEdge[] = [{ id: "e1", source: "a", target: "b" }];

describe("layoutDagNodes", () => {
  it("lays out nodes left-to-right when direction is LR", () => {
    const laidOut = layoutDagNodes(SAMPLE_NODES, SAMPLE_EDGES, "LR");
    expect(laidOut[1].position.x).toBeGreaterThan(laidOut[0].position.x);
  });

  it("lays out nodes top-to-bottom when direction is TB", () => {
    const laidOut = layoutDagNodes(SAMPLE_NODES, SAMPLE_EDGES, "TB");
    expect(laidOut[1].position.y).toBeGreaterThan(laidOut[0].position.y);
  });
});
