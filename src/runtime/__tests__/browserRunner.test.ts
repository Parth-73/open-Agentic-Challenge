import { describe, expect, it } from "vitest";
import { executeDagInBrowser, generateDagFromPrompt } from "../browserRunner";
import { DAG_TEMPLATES } from "../../data/templates";
import type { ByokConfig } from "../byok";

const DEMO_BYOK: ByokConfig = {
  provider: "demo",
  apiKey: "",
  baseUrl: "",
  model: "local-simulator",
};

describe("browserRunner", () => {
  it("executes all nodes in topological order in demo mode", async () => {
    const tpl = DAG_TEMPLATES[0];
    const statuses: Array<{ id: string; status: string }> = [];

    const logs = await executeDagInBrowser(
      tpl,
      "Test semiconductor tariff event",
      DEMO_BYOK,
      (id, status) => {
        statuses.push({ id, status });
      }
    );

    expect(logs).toHaveLength(tpl.nodes.length);
    expect(logs.every((l) => l.status === "success")).toBe(true);
    expect(logs.map((l) => l.nodeId)).toEqual(tpl.nodes.map((n) => n.id));
    expect(statuses.some((s) => s.status === "running")).toBe(true);
    expect(statuses.filter((s) => s.status === "success")).toHaveLength(tpl.nodes.length);
  });

  it("generates a 4-stage causal DAG from a natural language prompt", async () => {
    const generated = await generateDagFromPrompt("Track gold price spikes", DEMO_BYOK);
    expect(generated.nodes).toHaveLength(4);
    expect(generated.edges).toHaveLength(3);
    expect(generated.description).toBe("Track gold price spikes");
  });
});
