import { describe, expect, it } from "vitest";
import { buildStandaloneHtml } from "../exportStandaloneHtml";
import { compileDagToAgenticSpec } from "../../compiler/specCompiler";
import { DAG_TEMPLATES } from "../../data/templates";

describe("buildStandaloneHtml", () => {
  it("embeds manifest, network, and browser runner into a valid HTML document", () => {
    const { manifest, network } = compileDagToAgenticSpec(DAG_TEMPLATES[0]);
    const html = buildStandaloneHtml(manifest, network);

    expect(html).toContain("<!doctype html>");
    expect(html).toContain(network.name);
    expect(html).toContain('id="agentic-bundle"');
    expect(html).toContain(network.front_agent);
  });

  it("escapes closing script tags inside serialized JSON", () => {
    const { manifest, network } = compileDagToAgenticSpec(DAG_TEMPLATES[0]);
    const evilNetwork = { ...network, description: "</script><script>alert(1)</script>" };
    const html = buildStandaloneHtml(manifest, evilNetwork);

    expect(html).not.toContain("</script><script>alert(1)");
  });
});
