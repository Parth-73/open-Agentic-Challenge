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
