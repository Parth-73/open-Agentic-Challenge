import { describe, expect, it } from "vitest";
import {
  MAX_SHARE_PAYLOAD_CHARS,
  buildShareUrl,
  decodeShareFromHash,
  decodeWorkspaceShare,
  encodeWorkspaceShare,
  type WorkspaceShareState,
} from "../shareLink";
import { DAG_TEMPLATES } from "../../data/templates";


function encodeJsonBase64Url(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function sampleState(): WorkspaceShareState {
  return {
    dag: DAG_TEMPLATES[0],
    layoutDir: "TB",
    runInput: "Analyze NVDA — with unicode ✓ & emoji 🚀",
  };
}

describe("shareLink", () => {
  it("round-trips DAG, layout direction, and unicode run input", () => {
    const state = sampleState();
    const encoded = encodeWorkspaceShare(state);
    expect(encoded).not.toMatch(/[+/=]/);

    const decoded = decodeWorkspaceShare(`#ws=${encoded}`);
    expect(decoded).not.toBeNull();
    expect(decoded!.dag.id).toBe(state.dag.id);
    expect(decoded!.dag.nodes).toHaveLength(state.dag.nodes.length);
    expect(decoded!.layoutDir).toBe("TB");
    expect(decoded!.runInput).toBe(state.runInput);

    expect(decodeShareFromHash(`#ws=${encoded}`)?.dag.id).toBe(state.dag.id);
  });

  it("accepts raw ws= payloads and bare payloads", () => {
    const encoded = encodeWorkspaceShare(sampleState());
    expect(decodeWorkspaceShare(`ws=${encoded}`)?.layoutDir).toBe("TB");
    expect(decodeWorkspaceShare(encoded)?.layoutDir).toBe("TB");
  });

  it("sanitizes embedded DAGs and defaults invalid layout/runInput", () => {
    const payload = {
      v: 1,
      dag: {
        id: "x",
        nodes: [
          { id: "a", type: "trigger", position: { x: 0, y: 0 }, data: { label: "A" } },
          { id: "a", type: "trigger", position: { x: 0, y: 0 }, data: { label: "dup" } },
        ],
        edges: [{ id: "e", source: "a", target: "ghost" }],
      },
      layoutDir: "XX",
      runInput: 42,
    };
    const encoded = encodeJsonBase64Url(payload);
    const decoded = decodeWorkspaceShare(encoded);
    expect(decoded).not.toBeNull();
    expect(decoded!.dag.nodes).toHaveLength(1);
    expect(decoded!.dag.edges).toHaveLength(0);
    expect(decoded!.layoutDir).toBe("LR");
    expect(decoded!.runInput).toBe("");
  });

  it("builds a share URL preserving origin, path, and query", () => {
    const url = buildShareUrl("https://studio.example/app?tab=spec#old", sampleState());
    const parsed = new URL(url);
    expect(parsed.origin).toBe("https://studio.example");
    expect(parsed.pathname).toBe("/app");
    expect(parsed.search).toBe("?tab=spec");
    expect(parsed.hash.startsWith("#ws=")).toBe(true);
    expect(decodeShareFromHash(parsed.hash)?.dag.id).toBe(sampleState().dag.id);
  });

  it("returns null for malformed, unsupported, missing, or oversized payloads", () => {
    expect(decodeWorkspaceShare(null)).toBeNull();
    expect(decodeWorkspaceShare("")).toBeNull();
    expect(decodeWorkspaceShare("#ws=")).toBeNull();
    expect(decodeWorkspaceShare("#ws=!!!not-base64!!!")).toBeNull();
    expect(decodeWorkspaceShare("bm90LWpzb24")).toBeNull();
    expect(
      decodeWorkspaceShare(encodeJsonBase64Url({ v: 2, dag: DAG_TEMPLATES[0], layoutDir: "LR" }))
    ).toBeNull();
    expect(
      decodeWorkspaceShare(encodeJsonBase64Url({ v: 1, dag: { nodes: [] }, layoutDir: "LR" }))
    ).toBeNull();
    expect(decodeWorkspaceShare("A".repeat(MAX_SHARE_PAYLOAD_CHARS + 1))).toBeNull();
    expect(decodeShareFromHash("#other=value")).toBeNull();
  });

  it("throws when encoding a workspace that exceeds the URL payload cap", () => {
    const huge = {
      dag: { ...DAG_TEMPLATES[0], description: "x".repeat(MAX_SHARE_PAYLOAD_CHARS) },
      layoutDir: "LR" as const,
      runInput: "",
    };
    expect(() => encodeWorkspaceShare(huge)).toThrow(/too large/);
  });
});
