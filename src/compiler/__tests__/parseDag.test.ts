import { describe, expect, it } from "vitest";
import { parseNetworkJson, parsePersistedDag, sanitizeDagSpec } from "../parseDag";
import { DAG_TEMPLATES } from "../../data/templates";

describe("parseDag", () => {
  it("round-trips a valid template through sanitizeDagSpec", () => {
    const tpl = DAG_TEMPLATES[0];
    const parsed = sanitizeDagSpec(JSON.parse(JSON.stringify(tpl)));
    expect(parsed).not.toBeNull();
    expect(parsed!.nodes).toHaveLength(tpl.nodes.length);
    expect(parsed!.edges).toHaveLength(tpl.edges.length);
    expect(parsed!.id).toBe(tpl.id);
  });

  it("rejects malformed persisted payloads", () => {
    expect(parsePersistedDag(null)).toBeNull();
    expect(parsePersistedDag("{broken")).toBeNull();
    expect(parsePersistedDag(JSON.stringify({ nodes: [] }))).toBeNull();
    expect(parsePersistedDag(JSON.stringify({ nodes: "nope" }))).toBeNull();
    expect(parsePersistedDag(JSON.stringify(42))).toBeNull();
  });

  it("drops invalid nodes, duplicate ids, dangling edges, self loops, and coerces bad fields", () => {
    const parsed = sanitizeDagSpec({
      id: "x",
      nodes: [
        { id: "a", type: "trigger", position: { x: "bad", y: 5 }, data: { label: "A", kind: "trigger", status: "weird" } },
        { id: "a", type: "output", position: { x: 0, y: 0 }, data: { label: "dup", kind: "output" } },
        { id: "b", type: "unknown_kind", position: { x: 1, y: 2 }, data: { label: "", kind: "unknown_kind" } },
        { id: "", data: { label: "missing id" } },
        { id: "c", data: null },
      ],
      edges: [
        { id: "e1", source: "a", target: "b" },
        { id: "e2", source: "a", target: "b" },
        { id: "e3", source: "a", target: "missing" },
        { id: "e4", source: "a", target: "a" },
        "garbage",
      ],
    });
    expect(parsed).not.toBeNull();
    expect(parsed!.nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(parsed!.nodes[0].position).toEqual({ x: 0, y: 5 });
    expect(parsed!.nodes[0].data.status).toBe("idle");
    expect(parsed!.nodes[1].type).toBe("causal_agent");
    expect(parsed!.nodes[1].data.label).toBe("b");
    expect(parsed!.edges).toHaveLength(1);
    expect(parsed!.edges[0]).toMatchObject({ id: "e1", source: "a", target: "b" });
  });

  it("parses imported network JSON with wrapper and invalid agent kinds", () => {
    const net = parseNetworkJson(
      JSON.stringify({
        network: {
          id: "n1",
          name: "Net",
          description: "D",
          front_agent: "missing_front",
          agents: {
            a: { instructions: "Do A", kind: "trigger", downstream: ["b", 5, "ghost"] },
            b: { instructions: "", kind: "bogus", peer_manifest_url: "/agent-manifest.json" },
          },
        },
      })
    );
    expect(net).not.toBeNull();
    expect(net!.front_agent).toBe("a");
    expect(net!.agents.a.tools).toEqual([]);
    expect(net!.agents.b.kind).toBe("causal_agent");
    expect(net!.agents.b.instructions).toBe("b");
    expect(net!.agents.b.peer_manifest_url).toBe("/agent-manifest.json");
  });

  it("returns null for invalid network JSON", () => {
    expect(parseNetworkJson("nope")).toBeNull();
    expect(parseNetworkJson(JSON.stringify({ agents: {} }))).toBeNull();
    expect(parseNetworkJson(JSON.stringify({ agents: { a: "bad" } }))).toBeNull();
  });
});

describe("parseDag gate/loop fields", () => {
  it("preserves gateApproved and clamps maxIterations", () => {
    const parsed = sanitizeDagSpec({
      id: "gl",
      nodes: [
        { id: "g", type: "gate", position: { x: 0, y: 0 }, data: { label: "G", kind: "gate", gateApproved: false, status: "idle" } },
        { id: "l", type: "loop", position: { x: 0, y: 0 }, data: { label: "L", kind: "loop", maxIterations: 42, status: "idle" } },
        { id: "bad", type: "loop", position: { x: 0, y: 0 }, data: { label: "B", kind: "loop", maxIterations: "many", status: "idle" } },
      ],
      edges: [],
    });
    expect(parsed).not.toBeNull();
    expect(parsed!.nodes[0].data.gateApproved).toBe(false);
    expect(parsed!.nodes[1].data.maxIterations).toBe(5);
    expect(parsed!.nodes[2].data.maxIterations).toBeUndefined();
  });
});

describe("parseDag retries", () => {
  it("clamps retries to 0..3 and preserves valid values", () => {
    const parsed = sanitizeDagSpec({
      id: "r",
      nodes: [
        { id: "a", type: "causal_agent", position: { x: 0, y: 0 }, data: { label: "A", kind: "causal_agent", retries: 99, status: "idle" } },
        { id: "b", type: "causal_agent", position: { x: 0, y: 0 }, data: { label: "B", kind: "causal_agent", retries: -2, status: "idle" } },
        { id: "c", type: "causal_agent", position: { x: 0, y: 0 }, data: { label: "C", kind: "causal_agent", retries: 2.4, status: "idle" } },
      ],
      edges: [],
    });
    expect(parsed!.nodes[0].data.retries).toBe(3);
    expect(parsed!.nodes[1].data.retries).toBe(0);
    expect(parsed!.nodes[2].data.retries).toBe(2);
  });
});

describe("parseDag LLM tuning fields", () => {
  it("clamps temperature/maxTokens and trims/limits modelOverride", () => {
    const parsed = sanitizeDagSpec({
      id: "tune",
      nodes: [
        {
          id: "a",
          type: "causal_agent",
          position: { x: 0, y: 0 },
          data: {
            label: "A",
            kind: "causal_agent",
            temperature: 5,
            maxTokens: 99999,
            modelOverride: "  gpt-4o-mini  ",
            status: "idle",
          },
        },
        {
          id: "b",
          type: "causal_agent",
          position: { x: 0, y: 0 },
          data: {
            label: "B",
            kind: "causal_agent",
            temperature: -1,
            maxTokens: 0.2,
            modelOverride: "   ",
            status: "idle",
          },
        },
      ],
      edges: [],
    });
    expect(parsed!.nodes[0].data).toMatchObject({
      temperature: 2,
      maxTokens: 32768,
      modelOverride: "gpt-4o-mini",
    });
    expect(parsed!.nodes[1].data.temperature).toBe(0);
    expect(parsed!.nodes[1].data.maxTokens).toBe(1);
    expect(parsed!.nodes[1].data.modelOverride).toBeUndefined();
  });
});
