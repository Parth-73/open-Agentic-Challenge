import { describe, expect, it, vi } from "vitest";
import { fetchPeerManifest, fetchPeerNetwork, resolvePeerUrl } from "../peerDiscovery";

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("peerDiscovery", () => {
  it("resolves only http(s) and root-relative URLs", () => {
    expect(resolvePeerUrl("https://peer.test/agent-manifest.json")).toBe(
      "https://peer.test/agent-manifest.json"
    );
    expect(resolvePeerUrl("/agent-manifest.json", "https://local.test/app")).toBe(
      "https://local.test/agent-manifest.json"
    );
    expect(() => resolvePeerUrl("javascript:alert(1)")).toThrow(/Unsupported URL/);
    expect(() => resolvePeerUrl("//evil.test/agent-manifest.json")).toThrow(/Unsupported URL/);
    expect(() => resolvePeerUrl("file:///etc/passwd")).toThrow(/Unsupported URL/);
    expect(() => resolvePeerUrl("   ")).toThrow(/URL is required/);
  });

  it("fetches and normalizes a peer manifest", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        site_name: "Peer",
        spec_version: "0.3-mvp",
        networks: [
          { id: "ok", network_file: "/n.json" },
          { id: "bad" },
        ],
      })
    ) as unknown as typeof fetch;

    const manifest = await fetchPeerManifest("https://peer.test/agent-manifest.json", {
      fetchImpl,
    });
    expect(manifest.site_name).toBe("Peer");
    expect(manifest.networks).toEqual([{ id: "ok", network_file: "/n.json" }]);
  });

  it("reports HTTP errors and invalid JSON for manifests", async () => {
    const httpError = (async () => new Response("nope", { status: 404 })) as unknown as typeof fetch;
    await expect(
      fetchPeerManifest("https://peer.test/agent-manifest.json", { fetchImpl: httpError })
    ).rejects.toThrow(/HTTP 404/);

    const badJson = (async () => new Response("{oops", { status: 200 })) as unknown as typeof fetch;
    await expect(
      fetchPeerManifest("https://peer.test/agent-manifest.json", { fetchImpl: badJson })
    ).rejects.toThrow(/not valid JSON/);
  });

  it("fetches a network relative to the manifest and normalizes it", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url === "https://peer.test/agent-manifest.json") {
        return jsonResponse({
          site_name: "Peer",
          networks: [{ id: "net", network_file: "/networks/net.network.json" }],
        });
      }
      if (url === "https://peer.test/networks/net.network.json") {
        return jsonResponse({
          id: "net",
          front_agent: "a",
          agents: {
            a: { instructions: "Start", kind: "trigger", downstream: ["ghost", "b"] },
            b: { instructions: "End", kind: "output" },
          },
        });
      }
      throw new Error(`unexpected ${url}`);
    }) as unknown as typeof fetch;

    const result = await fetchPeerNetwork("https://peer.test/agent-manifest.json", "net", {
      fetchImpl,
    });
    expect(result.networkMeta.id).toBe("net");
    expect(result.network.front_agent).toBe("a");
    expect(result.network.agents.a.downstream).toEqual(["b"]);
  });

  it("errors when a requested network id is not declared or network file is missing", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      if (String(input).endsWith("agent-manifest.json")) {
        return jsonResponse({
          site_name: "Peer",
          networks: [{ id: "net", network_file: "/missing.json" }],
        });
      }
      return new Response("missing", { status: 404 });
    }) as unknown as typeof fetch;

    await expect(
      fetchPeerNetwork("https://peer.test/agent-manifest.json", "other", { fetchImpl })
    ).rejects.toThrow(/was not found/);

    await expect(
      fetchPeerNetwork("https://peer.test/agent-manifest.json", "net", { fetchImpl })
    ).rejects.toThrow(/Failed to load network file \(HTTP 404\)/);
  });
});
