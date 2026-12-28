import { describe, expect, it } from "vitest";
import { compileDagToAgenticSpec, validateDagSpec } from "../specCompiler";
import { DAG_TEMPLATES } from "../../data/templates";

describe("specCompiler", () => {
  it("compiles a valid template into agent-manifest.json and network.json", () => {
    const tpl = DAG_TEMPLATES[0];
    const { manifest, network } = compileDagToAgenticSpec(tpl);

    expect(manifest.spec_version).toBe("0.3-mvp");
    expect(manifest.byok_supported).toBe(true);
    expect(manifest.networks[0].id).toBe(tpl.id);
    expect(network.front_agent).toBe(tpl.nodes[0].id);
    expect(Object.keys(network.agents)).toHaveLength(tpl.nodes.length);
  });

  it("validates all built-in templates as valid", () => {
    for (const tpl of DAG_TEMPLATES) {
      const result = validateDagSpec(tpl);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    }
  });

  it("detects cycles in a DAG", () => {
    const cyclic = {
      ...DAG_TEMPLATES[0],
      edges: [
        ...DAG_TEMPLATES[0].edges,
        {
          id: "cycle-back",
          source: DAG_TEMPLATES[0].nodes[2].id,
          target: DAG_TEMPLATES[0].nodes[0].id,
        },
      ],
    };
    const result = validateDagSpec(cyclic);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.toLowerCase().includes("cycle"))).toBe(true);
  });

  it("errors when peer_agentic_site node is missing peerManifestUrl", () => {
    const missingUrl = {
      id: "bad-peer",
      name: "Bad Peer",
      description: "Missing URL",
      nodes: [
        {
          id: "p1",
          type: "peer_agentic_site" as const,
          position: { x: 0, y: 0 },
          data: {
            label: "Peer",
            kind: "peer_agentic_site" as const,
            instructions: "Fetch peer",
            status: "idle" as const,
          },
        },
      ],
      edges: [],
    };
    const result = validateDagSpec(missingUrl);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("peerManifestUrl"))).toBe(true);
  });
});

describe("specCompiler validation edge cases", () => {
  const baseNode = (id: string, overrides: Record<string, unknown> = {}) => ({
    id,
    type: "causal_agent" as const,
    position: { x: 0, y: 0 },
    data: {
      label: id,
      kind: "causal_agent" as const,
      instructions: "Do something",
      status: "idle" as const,
      ...overrides,
    },
  });

  it("errors on duplicate node ids and missing edge references", () => {
    const dag = {
      id: "d",
      name: "D",
      description: "D",
      nodes: [baseNode("a"), baseNode("a")],
      edges: [{ id: "e1", source: "a", target: "ghost" }],
    };
    const result = validateDagSpec(dag);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("Duplicate node id"))).toBe(true);
    expect(result.errors.some((e) => e.includes("missing node"))).toBe(true);
  });

  it("rejects unsafe peer and data URLs and warns on missing dataUrl", () => {
    const dag = {
      id: "d",
      name: "D",
      description: "D",
      nodes: [
        baseNode("peer", { kind: "peer_agentic_site", peerManifestUrl: "javascript:alert(1)" }),
        baseNode("fetch", { kind: "data_fetch", dataUrl: "file:///etc/passwd" }),
        baseNode("emptyFetch", { kind: "data_fetch" }),
      ],
      edges: [],
    };
    const result = validateDagSpec(dag);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("invalid peerManifestUrl"))).toBe(true);
    expect(result.errors.some((e) => e.includes("invalid dataUrl"))).toBe(true);
    expect(result.warnings.some((w) => w.includes("no dataUrl configured"))).toBe(true);
  });

  it("accepts root-relative and https URLs and warns on duplicate edges", () => {
    const dag = {
      id: "d",
      name: "D",
      description: "D",
      nodes: [
        baseNode("peer", { kind: "peer_agentic_site", peerManifestUrl: "/agent-manifest.json" }),
        baseNode("fetch", { kind: "data_fetch", dataUrl: "https://api.example.com/data" }),
      ],
      edges: [
        { id: "e1", source: "peer", target: "fetch" },
        { id: "e2", source: "peer", target: "fetch" },
      ],
    };
    const result = validateDagSpec(dag);
    expect(result.valid).toBe(true);
    expect(result.warnings.some((w) => w.includes("Duplicate edge"))).toBe(true);
  });
});

describe("specCompiler gate/loop validation", () => {
  it("warns for unapproved gates and out-of-range loop iterations", () => {
    const dag = {
      id: "gl",
      name: "GL",
      description: "GL",
      nodes: [
        {
          id: "g",
          type: "gate" as const,
          position: { x: 0, y: 0 },
          data: { label: "Gate", kind: "gate" as const, instructions: "check", status: "idle" as const, gateApproved: false },
        },
        {
          id: "l",
          type: "loop" as const,
          position: { x: 0, y: 0 },
          data: { label: "Loop", kind: "loop" as const, instructions: "iterate", status: "idle" as const, maxIterations: 99 },
        },
      ],
      edges: [],
    };
    const result = validateDagSpec(dag);
    expect(result.valid).toBe(true);
    expect(result.warnings.some((w) => w.includes("not approved"))).toBe(true);
    expect(result.warnings.some((w) => w.includes("clamped"))).toBe(true);
  });
});

describe("specCompiler gate/loop metadata", () => {
  it("compiles gate_approved and clamped max_iterations into network JSON and round-trips via parser", async () => {
    const { parseNetworkJson } = await import("../parseDag");
    const dag = {
      id: "gl",
      name: "GL",
      description: "GL",
      nodes: [
        {
          id: "gate",
          type: "gate" as const,
          position: { x: 0, y: 0 },
          data: { label: "Gate", kind: "gate" as const, instructions: "check", status: "idle" as const, gateApproved: true },
        },
        {
          id: "loop",
          type: "loop" as const,
          position: { x: 0, y: 0 },
          data: { label: "Loop", kind: "loop" as const, instructions: "iterate", status: "idle" as const, maxIterations: 9 },
        },
      ],
      edges: [{ id: "e", source: "gate", target: "loop" }],
    };
    const { network } = compileDagToAgenticSpec(dag);
    expect(network.agents.gate.gate_approved).toBe(true);
    expect(network.agents.loop.max_iterations).toBe(5);

    const parsed = parseNetworkJson(JSON.stringify(network));
    expect(parsed?.agents.gate.gate_approved).toBe(true);
    expect(parsed?.agents.loop.max_iterations).toBe(5);
  });

  it("omits gate/loop metadata for other node kinds", () => {
    const { network } = compileDagToAgenticSpec(DAG_TEMPLATES[0]);
    const first = Object.values(network.agents)[0];
    expect(first.gate_approved).toBeUndefined();
    expect(first.max_iterations).toBeUndefined();
  });
});

describe("specCompiler data_url metadata", () => {
  it("compiles data_url for data_fetch nodes and round-trips via parser", async () => {
    const { parseNetworkJson } = await import("../parseDag");
    const dag = {
      id: "df",
      name: "DF",
      description: "DF",
      nodes: [
        {
          id: "fetch",
          type: "data_fetch" as const,
          position: { x: 0, y: 0 },
          data: {
            label: "Fetch",
            kind: "data_fetch" as const,
            instructions: "fetch",
            dataUrl: "  https://api.example.com/prices.json  ",
            status: "idle" as const,
          },
        },
      ],
      edges: [],
    };
    const { network } = compileDagToAgenticSpec(dag);
    expect(network.agents.fetch.data_url).toBe("https://api.example.com/prices.json");
    const parsed = parseNetworkJson(JSON.stringify(network));
    expect(parsed?.agents.fetch.data_url).toBe("https://api.example.com/prices.json");
  });
});

describe("specCompiler LLM tuning metadata", () => {
  it("compiles clamped tuning metadata and round-trips via parseNetworkJson", async () => {
    const { parseNetworkJson } = await import("../parseDag");
    const dag = {
      id: "tune",
      name: "Tune",
      description: "Tune",
      nodes: [
        {
          id: "a",
          type: "causal_agent" as const,
          position: { x: 0, y: 0 },
          data: {
            label: "A",
            kind: "causal_agent" as const,
            instructions: "x",
            temperature: 0.75,
            maxTokens: 512,
            modelOverride: "  gpt-4o-mini  ",
            status: "idle" as const,
          },
        },
        {
          id: "b",
          type: "causal_agent" as const,
          position: { x: 0, y: 0 },
          data: {
            label: "B",
            kind: "causal_agent" as const,
            instructions: "y",
            temperature: 5,
            maxTokens: 999999,
            status: "idle" as const,
          },
        },
      ],
      edges: [],
    };
    const { network } = compileDagToAgenticSpec(dag);
    expect(network.agents.a).toMatchObject({
      temperature: 0.75,
      max_tokens: 512,
      model: "gpt-4o-mini",
    });
    expect(network.agents.b.temperature).toBe(2);
    expect(network.agents.b.max_tokens).toBe(32768);
    const parsed = parseNetworkJson(JSON.stringify(network));
    expect(parsed?.agents.a).toMatchObject({
      temperature: 0.75,
      max_tokens: 512,
      model: "gpt-4o-mini",
    });

    const validation = validateDagSpec(dag);
    expect(validation.warnings.some((w) => w.includes("temperature is clamped"))).toBe(true);
    expect(validation.warnings.some((w) => w.includes("maxTokens is clamped"))).toBe(true);
  });
});
