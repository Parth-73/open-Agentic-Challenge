import { afterEach, describe, expect, it, vi } from "vitest";
import handler from "../[...path]";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

function mockUpstream(response: Response) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return response;
  }) as unknown as typeof fetch;
  return calls;
}

describe("nvidia edge proxy", () => {
  it("forwards allowed POST chat completions (vercel /api/nvidia prefix)", async () => {
    const calls = mockUpstream(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json", "x-request-id": "req-1" },
      })
    );
    const req = new Request("https://site.test/api/nvidia/chat/completions", {
      method: "POST",
      headers: { authorization: "Bearer nvapi-test", "content-type": "application/json" },
      body: JSON.stringify({ model: "m" }),
    });

    const res = await handler(req);
    expect(res.status).toBe(200);
    expect(calls[0].url).toBe("https://integrate.api.nvidia.com/v1/chat/completions");
    expect(new Headers(calls[0].init?.headers).get("authorization")).toBe("Bearer nvapi-test");
    expect(res.headers.get("x-request-id")).toBe("req-1");
  });

  it("accepts the dev /nvidia-api prefix too", async () => {
    const calls = mockUpstream(new Response("{}", { status: 200 }));
    const res = await handler(new Request("https://site.test/nvidia-api/chat/completions", { method: "POST", body: "{}" }));
    expect(res.status).toBe(200);
    expect(calls[0].url).toBe("https://integrate.api.nvidia.com/v1/chat/completions");
  });

  it("blocks non-allowlisted paths and path traversal", async () => {
    const calls = mockUpstream(new Response("{}"));
    for (const path of ["/api/nvidia/admin/keys", "/api/nvidia/../secret"]) {
      const res = await handler(new Request(`https://site.test${path}`, { method: "POST" }));
      expect(res.status).toBe(404);
    }
    expect(calls).toHaveLength(0);
  });

  it("rejects disallowed methods with 405", async () => {
    mockUpstream(new Response("{}"));
    const res = await handler(
      new Request("https://site.test/api/nvidia/chat/completions", { method: "DELETE" })
    );
    expect(res.status).toBe(405);
  });

  it("rejects oversized request bodies with 413", async () => {
    mockUpstream(new Response("{}"));
    const res = await handler(
      new Request("https://site.test/api/nvidia/chat/completions", {
        method: "POST",
        headers: { "content-length": String(2_000_000) },
        body: "{}",
      })
    );
    expect(res.status).toBe(413);
  });

  it("returns 502 when upstream fetch fails", async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    const res = await handler(
      new Request("https://site.test/api/nvidia/chat/completions", { method: "POST", body: "{}" })
    );
    expect(res.status).toBe(502);
  });
});
