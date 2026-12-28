import { describe, expect, it } from "vitest";
import { diffDagSpecs } from "../dagDiff";
import type { AgentDagSpec } from "../../types/dag";

function dag(partial: Partial<AgentDagSpec> & { nodes: AgentDagSpec["nodes"]; edges?: AgentDagSpec["edges"] }): AgentDagSpec {
  return {
    id: "d",
    name: "D",
    description: "D",
    edges: [],
    ...partial,
  };
}

function node(
  id: string,
  data: Partial<AgentDagSpec["nodes"][number]["data"]> = {}
): AgentDagSpec["nodes"][number] {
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

describe("diffDagSpecs", () => {
  it("detects added, removed, changed, and unchanged nodes plus edge deltas", () => {
    const current = dag({
      nodes: [
        node("same"),
        node("changed", { instructions: "old", label: "Old Label" }),
        node("removed"),
      ],
      edges: [
        { id: "e1", source: "same", target: "changed" },
        { id: "e2", source: "changed", target: "removed" },
      ],
    });
    const next = dag({
      nodes: [
        node("same"),
        node("changed", { instructions: "new", label: "New Label", retries: 2 }),
        node("added", { kind: "gate", gateApproved: true }),
      ],
      edges: [
        { id: "e1", source: "same", target: "changed" },
        { id: "e3", source: "changed", target: "added" },
      ],
    });

    const diff = diffDagSpecs(current, next);
    expect(diff.nodes.map((n) => [n.nodeId, n.verdict])).toEqual([
      ["same", "unchanged"],
      ["changed", "changed"],
      ["removed", "removed"],
      ["added", "added"],
    ]);
    expect(diff.nodes[1].changedFields).toEqual(["label", "instructions", "retries"]);
    expect(diff.nodes[3]).toMatchObject({ kind: "gate", label: "added" });
    expect(diff.summary).toEqual({
      added: 1,
      removed: 1,
      changed: 1,
      unchanged: 1,
      edgesAdded: 1,
      edgesRemoved: 1,
    });
  });

  it("detects kind changes and runtime metadata changes", () => {
    const current = dag({ nodes: [node("a", { kind: "loop", maxIterations: 2 })] });
    const next = dag({
      nodes: [
        node("a", {
          kind: "gate",
          gateApproved: false,
          dataUrl: "https://api.example.test/x.json",
          peerManifestUrl: "/agent-manifest.json",
        }),
      ],
    });
    const diff = diffDagSpecs(current, next);
    expect(diff.nodes[0].verdict).toBe("changed");
    expect(diff.nodes[0].changedFields).toEqual([
      "kind",
      "peerManifestUrl",
      "dataUrl",
      "gateApproved",
      "maxIterations",
    ]);
    expect(diff.summary.changed).toBe(1);
    expect(diff.summary.edgesAdded).toBe(0);
  });

  it("returns all unchanged for identical DAGs", () => {
    const spec = dag({
      nodes: [node("a"), node("b")],
      edges: [{ id: "e", source: "a", target: "b" }],
    });
    const diff = diffDagSpecs(spec, spec);
    expect(diff.nodes.every((n) => n.verdict === "unchanged")).toBe(true);
    expect(diff.summary).toEqual({
      added: 0,
      removed: 0,
      changed: 0,
      unchanged: 2,
      edgesAdded: 0,
      edgesRemoved: 0,
    });
  });
});
