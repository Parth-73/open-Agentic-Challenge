import { describe, expect, it } from "vitest";
import { networkToDagSpec, type NetworkDagInput } from "../networkToDag";

const NETWORK: NetworkDagInput = {
  id: "peer-net",
  name: "Peer Net",
  description: "Peer network description",
  front_agent: "a",
  agents: {
    a: {
      instructions: "Start",
      kind: "trigger",
      downstream: ["gate", "ghost", "a"],
    },
    gate: {
      instructions: "Check",
      kind: "gate",
      gate_approved: true,
      downstream: ["loop"],
    },
    loop: {
      instructions: "Iterate",
      kind: "loop",
      max_iterations: 4,
      retries: 2,
      downstream: ["fetch"],
    },
    fetch: {
      instructions: "Fetch prices",
      kind: "data_fetch",
      data_url: "https://api.example.test/prices.json",
      downstream: ["peer"],
    },
    peer: {
      instructions: "Query peer",
      kind: "peer_agentic_site",
      peer_manifest_url: "/agent-manifest.json",
    },
    weird: {
      kind: "unknown_kind",
      downstream: ["a"],
    },
  },
};

describe("networkToDagSpec", () => {
  it("converts agents, metadata, and filters dangling/self/duplicate edges", () => {
    const dag = networkToDagSpec(NETWORK);
    expect(dag.id).toBe("peer-net");
    expect(dag.name).toBe("Peer Net");
    expect(dag.description).toBe("Peer network description");
    expect(dag.nodes).toHaveLength(6);

    const gate = dag.nodes.find((n) => n.id === "gate")!;
    expect(gate.data.gateApproved).toBe(true);
    expect(gate.data.label).toBe("gate");

    const loop = dag.nodes.find((n) => n.id === "loop")!;
    expect(loop.data.maxIterations).toBe(4);
    expect(loop.data.retries).toBe(2);

    const fetch = dag.nodes.find((n) => n.id === "fetch")!;
    expect(fetch.data.dataUrl).toBe("https://api.example.test/prices.json");

    const peer = dag.nodes.find((n) => n.id === "peer")!;
    expect(peer.data.peerManifestUrl).toBe("/agent-manifest.json");

    const weird = dag.nodes.find((n) => n.id === "weird")!;
    expect(weird.data.kind).toBe("causal_agent");
    expect(weird.type).toBe("causal_agent");
    expect(weird.data.instructions).toBe("weird");

    expect(dag.edges.map((e) => `${e.source}->${e.target}`)).toEqual([
      "a->gate",
      "gate->loop",
      "loop->fetch",
      "fetch->peer",
      "weird->a",
    ]);
    // laid out positions differ across stages
    const a = dag.nodes.find((n) => n.id === "a")!;
    const peerNode = dag.nodes.find((n) => n.id === "peer")!;
    expect(peerNode.position.x).toBeGreaterThan(a.position.x);
  });

  it("falls back to defaults for missing metadata", () => {
    const dag = networkToDagSpec({
      id: "",
      agents: { solo: { instructions: "Do it", kind: "output" } },
    });
    expect(dag.id.startsWith("imported_")).toBe(true);
    expect(dag.name).toBe("Imported Network");
    expect(dag.description).toContain("Imported from Open Agentic Web");
    expect(dag.edges).toEqual([]);
    expect(dag.nodes).toHaveLength(1);
  });
});

describe("networkToDag LLM tuning metadata", () => {
  it("maps model, temperature, and max_tokens onto DAG node fields", async () => {
    const { networkToDagSpec } = await import("../networkToDag");
    const dag = networkToDagSpec({
      id: "tune",
      agents: {
        a: { instructions: "x", model: " gpt-4o-mini ", temperature: 0.5, max_tokens: 400 },
      },
    });
    expect(dag.nodes[0].data).toMatchObject({
      modelOverride: "gpt-4o-mini",
      temperature: 0.5,
      maxTokens: 400,
    });
  });
});
