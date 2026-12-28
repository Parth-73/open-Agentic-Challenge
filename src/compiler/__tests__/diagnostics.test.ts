import { describe, expect, it } from "vitest";
import { analyzeDag } from "../diagnostics";
import type { AgentDagNode, AgentDagSpec } from "../../types/dag";

function node(
  id: string,
  data: Partial<AgentDagNode["data"]> = {}
): AgentDagNode {
  return {
    id,
    type: data.kind ?? "causal_agent",
    position: { x: 0, y: 0 },
    data: {
      label: id,
      kind: "causal_agent",
      instructions: `do ${id}`,
      status: "idle",
      ...data,
    },
  };
}

function dag(
  nodes: AgentDagNode[],
  edges: Array<[string, string]> = []
): AgentDagSpec {
  return {
    id: "d",
    name: "D",
    description: "D",
    nodes,
    edges: edges.map(([source, target], i) => ({ id: `e${i}`, source, target })),
  };
}

describe("analyzeDag", () => {
  it("reports a healthy linear DAG with critical path and LLM call estimate", () => {
    const result = analyzeDag(
      dag(
        [
          node("t", { kind: "trigger", label: "Trigger" }),
          node("a", { label: "Analyze" }),
          node("o", { kind: "output", label: "Output" }),
        ],
        [
          ["t", "a"],
          ["a", "o"],
        ]
      )
    );
    expect(result.errors).toBe(0);
    expect(result.warnings).toBe(0);
    expect(result.summary).toMatchObject({
      nodeCount: 3,
      edgeCount: 2,
      rootCount: 1,
      sinkCount: 1,
      maxDepth: 3,
      criticalPath: ["t", "a", "o"],
      estimatedLlmCalls: 3,
    });
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]).toMatchObject({
      code: "critical_path",
      severity: "info",
      nodeIds: ["t", "a", "o"],
    });
  });

  it("flags cycles as errors and skips critical path for cyclic graphs", () => {
    const result = analyzeDag(
      dag(
        [node("a"), node("b"), node("o", { kind: "output" })],
        [
          ["a", "b"],
          ["b", "a"],
          ["b", "o"],
        ]
      )
    );
    expect(result.errors).toBe(1);
    expect(result.diagnostics[0].code).toBe("cycle");
    expect(result.diagnostics[0].nodeIds).toEqual(["a", "b"]);
    expect(result.summary.rootCount).toBe(0);
  });

  it("warns about multiple roots, unapproved gates, dead ends, isolated nodes, and missing output", () => {
    const result = analyzeDag(
      dag(
        [
          node("r1", { kind: "trigger", label: "Root 1" }),
          node("r2", { kind: "trigger", label: "Root 2" }),
          node("g", { kind: "gate", label: "Gate", gateApproved: false }),
          node("dead", { label: "Dead End" }),
          node("iso", { label: "Isolated" }),
        ],
        [
          ["r1", "g"],
          ["r2", "dead"],
        ]
      )
    );
    const codes = result.diagnostics.map((d) => d.code);
    expect(codes).toContain("gate_unapproved");
    expect(codes).toContain("no_output");
    expect(codes).toContain("dead_end");
    expect(codes).toContain("isolated_node");
    expect(codes).toContain("multiple_roots");
    expect(result.errors).toBe(0);
    expect(result.warnings).toBeGreaterThanOrEqual(4);
    // Unapproved gate blocks itself and its downstream; dead/root/isolated still counted.
    expect(result.summary.estimatedLlmCalls).toBe(4);
  });

  it("requires an Output node and does not warn about sink dead-ends when an Output exists", () => {
    const result = analyzeDag(
      dag(
        [node("a"), node("o", { kind: "output" })],
        [["a", "o"]]
      )
    );
    expect(result.diagnostics.some((d) => d.code === "no_output")).toBe(false);
    expect(result.diagnostics.some((d) => d.code === "dead_end")).toBe(false);
  });

  it("estimates loop iterations and retries, reports fan-out, and accounts for approved gates", () => {
    const result = analyzeDag(
      dag(
        [
          node("t", { kind: "trigger" }),
          node("l", { kind: "loop", maxIterations: 3, retries: 1 }),
          node("g", { kind: "gate", gateApproved: true }),
          node("x1"),
          node("x2"),
          node("x3"),
          node("x4"),
          node("o", { kind: "output" }),
        ],
        [
          ["t", "l"],
          ["l", "g"],
          ["g", "x1"],
          ["g", "x2"],
          ["g", "x3"],
          ["g", "x4"],
          ["x1", "o"],
        ]
      )
    );
    // t=1, loop=3*2=6, g=1, x1..x4=4, o=1 => 13
    expect(result.summary.estimatedLlmCalls).toBe(13);
    expect(result.summary.maxDepth).toBe(5);
    expect(result.diagnostics.find((d) => d.code === "fan_out")?.nodeIds).toEqual(["g"]);
    expect(result.diagnostics.find((d) => d.code === "retry_amplification")?.message).toContain(
      "~13"
    );
  });

  it("reports an empty DAG as an error", () => {
    const result = analyzeDag(dag([]));
    expect(result.errors).toBe(1);
    expect(result.diagnostics[0].code).toBe("empty_dag");
    expect(result.summary.estimatedLlmCalls).toBe(0);
  });
});
