import { describe, expect, it, vi } from "vitest";
import {
  callByokChat,
  callByokChatWithUsage,
  parseByokConfig,
  resolveChatEndpoint,
  type ByokConfig,
} from "../byok";

const BASE: ByokConfig = {
  provider: "openai",
  apiKey: "sk-test",
  baseUrl: "https://api.example.test/v1",
  model: "test-model",
};

describe("byok hardening", () => {
  it("parses valid persisted config and repairs missing fields", () => {
    const parsed = parseByokConfig(
      JSON.stringify({ provider: "openrouter", apiKey: "sk-1" })
    );
    expect(parsed.provider).toBe("openrouter");
    expect(parsed.apiKey).toBe("sk-1");
    expect(parsed.baseUrl).toBe("https://openrouter.ai/api/v1");
    expect(parsed.model).toBe("meta-llama/llama-3.1-8b-instruct:free");
  });

  it("falls back to demo defaults for corrupted or unknown config", () => {
    expect(parseByokConfig("not json").provider).toBe("demo");
    expect(parseByokConfig(JSON.stringify({ provider: "evil", apiKey: 42 })).provider).toBe(
      "demo"
    );
    expect(parseByokConfig(null).provider).toBe("demo");
  });

  it("trims trailing slashes when resolving endpoints", () => {
    expect(
      resolveChatEndpoint({ ...BASE, baseUrl: "https://api.example.test/v1///" })
    ).toBe("https://api.example.test/v1/chat/completions");
  });

  it("rejects non-http base URLs", async () => {
    await expect(
      callByokChat({ ...BASE, baseUrl: "javascript:alert(1)" }, "sys", "user")
    ).rejects.toThrow(/Invalid LLM base URL/);
  });

  it("sends auth header and parses content with injectable fetch", async () => {
    const fetchImpl = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer sk-test");
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "  hello  " } }] }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const out = await callByokChat(BASE, "sys", "user", { fetchImpl });
    expect(out).toBe("hello");
  });

  it("times out slow LLM calls", async () => {
    const fetchImpl = ((_input: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      })) as unknown as typeof fetch;

    await expect(
      callByokChat(BASE, "sys", "user", { fetchImpl, timeoutMs: 10 })
    ).rejects.toThrow(/timed out/);
  });
});

describe("byok key persistence modes", () => {
  function createStorage(): Storage {
    const store = new Map<string, string>();
    return {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (key) => store.get(key) ?? null,
      key: (index) => [...store.keys()][index] ?? null,
      removeItem: (key) => void store.delete(key),
      setItem: (key, value) => void store.set(key, value),
    };
  }

  it("persists key to localStorage when rememberKey is true (or omitted)", async () => {
    const { loadByokConfig, saveByokConfig } = await import("../byok");
    const local = createStorage();
    const session = createStorage();
    vi.stubGlobal("localStorage", local);
    vi.stubGlobal("sessionStorage", session);

    expect(saveByokConfig({ ...BASE, apiKey: "sk-remember", rememberKey: true })).toBe(true);
    expect(local.getItem("open_agentic_dag_byok_v1")).toContain("sk-remember");
    expect(session.getItem("open_agentic_dag_byok_session_key_v1")).toBeNull();
    expect(loadByokConfig().apiKey).toBe("sk-remember");
    vi.unstubAllGlobals();
  });

  it("stores key only in sessionStorage when rememberKey is false", async () => {
    const { loadByokConfig, saveByokConfig } = await import("../byok");
    const local = createStorage();
    const session = createStorage();
    vi.stubGlobal("localStorage", local);
    vi.stubGlobal("sessionStorage", session);

    saveByokConfig({ ...BASE, apiKey: "sk-tabonly", rememberKey: false });
    expect(local.getItem("open_agentic_dag_byok_v1")).not.toContain("sk-tabonly");
    expect(session.getItem("open_agentic_dag_byok_session_key_v1")).toBe("sk-tabonly");
    const loaded = loadByokConfig();
    expect(loaded.apiKey).toBe("sk-tabonly");
    expect(loaded.rememberKey).toBe(false);
    expect(loaded.baseUrl).toBe(BASE.baseUrl);

    // Switching back to remember=true clears the session copy
    saveByokConfig({ ...BASE, apiKey: "sk-remember", rememberKey: true });
    expect(session.getItem("open_agentic_dag_byok_session_key_v1")).toBeNull();
    vi.unstubAllGlobals();
  });

  it("returns empty key when tab-only storage is unavailable", async () => {
    const { loadByokConfig, saveByokConfig } = await import("../byok");
    const local = createStorage();
    const session = createStorage();
    const originalSet = session.setItem;
    session.setItem = () => {
      throw new Error("blocked");
    };
    session.getItem = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("localStorage", local);
    vi.stubGlobal("sessionStorage", session);

    expect(saveByokConfig({ ...BASE, apiKey: "sk-tabonly", rememberKey: false })).toBe(true);
    expect(loadByokConfig().apiKey).toBe("");
    session.setItem = originalSet;
    vi.unstubAllGlobals();
  });
});

describe("byok token usage", () => {
  it("parses explicit total_tokens from provider responses", async () => {
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "hi" } }],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )) as unknown as typeof fetch;
    const result = await callByokChatWithUsage(BASE, "sys", "user", { fetchImpl });
    expect(result.content).toBe("hi");
    expect(result.usage).toEqual({ promptTokens: 10, completionTokens: 5, totalTokens: 15 });
  });

  it("sums prompt and completion tokens when total_tokens is missing and ignores invalid usage", async () => {
    const sumFetch = (async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "ok" } }],
          usage: { prompt_tokens: 7, completion_tokens: 3 },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )) as unknown as typeof fetch;
    expect((await callByokChatWithUsage(BASE, "sys", "user", { fetchImpl: sumFetch })).usage).toEqual({
      promptTokens: 7,
      completionTokens: 3,
      totalTokens: 10,
    });

    const badFetch = (async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "ok" } }],
          usage: { total_tokens: -5, prompt_tokens: "nope" },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )) as unknown as typeof fetch;
    expect((await callByokChatWithUsage(BASE, "sys", "user", { fetchImpl: badFetch })).usage).toBeUndefined();
  });
});

describe("byok SSE streaming", () => {
  function sseResponse(chunks: string[], contentType = "text/event-stream"): Response {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    });
    return new Response(stream, { status: 200, headers: { "content-type": contentType } });
  }

  it("requests streaming, emits token deltas, and parses usage from the stream", async () => {
    const deltas: string[] = [];
    const fetchImpl = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.stream).toBe(true);
      expect(body.stream_options).toEqual({ include_usage: true });
      return sseResponse([
        ': keepalive\n\n',
        'data: {"choices":[{"delta":{"content":"Hel',
        'lo"}}]}\n\ndata: {"choices":[{"delta":{"content":" world"}}]}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15}}\n\n',
        "data: [DONE]\n\n",
        'data: {"choices":[{"delta":{"content":"ignored-after-done"}}]}\n',
      ]);
    }) as unknown as typeof fetch;

    const result = await callByokChatWithUsage(BASE, "sys", "user", {
      fetchImpl,
      onToken: (delta) => deltas.push(delta),
    });

    expect(deltas).toEqual(["Hello", " world"]);
    expect(result.content).toBe("Hello world");
    expect(result.usage).toEqual({ promptTokens: 10, completionTokens: 5, totalTokens: 15 });
  });

  it("falls back to a JSON body when a server ignores the stream option", async () => {
    const deltas: string[] = [];
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "  plain  " } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as unknown as typeof fetch;

    const result = await callByokChatWithUsage(BASE, "sys", "user", {
      fetchImpl,
      onToken: (delta) => deltas.push(delta),
    });
    expect(deltas).toEqual([]);
    expect(result.content).toBe("plain");
  });

  it("throws retryable ByokRequestError on streaming HTTP failures and aborts mid-stream", async () => {
    const failFetch = (async () =>
      new Response("busy", { status: 503 })) as unknown as typeof fetch;
    await expect(
      callByokChatWithUsage(BASE, "sys", "user", { fetchImpl: failFetch, onToken: () => {} })
    ).rejects.toMatchObject({ name: "ByokRequestError", status: 503, retryable: true });

    const encoder = new TextEncoder();
    const controller = new AbortController();
    const streamingFetch = (async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(streamController) {
            streamController.enqueue(
              encoder.encode('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n')
            );
          },
        }),
        { status: 200, headers: { "content-type": "text/event-stream" } }
      )) as unknown as typeof fetch;

    const promise = callByokChatWithUsage(BASE, "sys", "user", {
      fetchImpl: streamingFetch,
      onToken: () => controller.abort(),
      signal: controller.signal,
    });
    await expect(promise).rejects.toThrow(/Aborted/);
  });

  it("ignores malformed SSE chunks and yields empty response when nothing valid arrives", async () => {
    const fetchImpl = (async () =>
      sseResponse(["data: {not-json}\n\n", "event: ping\n\n", "data: [DONE]\n\n"])) as unknown as typeof fetch;
    const result = await callByokChatWithUsage(BASE, "sys", "user", {
      fetchImpl,
      onToken: () => {},
    });
    expect(result.content).toBe("(empty response)");
  });
});

describe("byok per-call tuning overrides", () => {
  it("sends model, temperature, and max_tokens overrides and clamps out-of-range values", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    await callByokChatWithUsage(BASE, "sys", "user", {
      fetchImpl,
      model: "  gpt-4o-mini  ",
      temperature: 0.9,
      maxTokens: 256.4,
    });
    await callByokChatWithUsage(BASE, "sys", "user", {
      fetchImpl,
      temperature: 9,
      maxTokens: 999999,
    });
    await callByokChatWithUsage(BASE, "sys", "user", { fetchImpl, model: "   " });

    expect(bodies[0]).toMatchObject({
      model: "gpt-4o-mini",
      temperature: 0.9,
      max_tokens: 256,
    });
    expect(bodies[1]).toMatchObject({
      model: "test-model",
      temperature: 2,
      max_tokens: 32768,
    });
    expect(bodies[2].model).toBe("test-model");
    expect(bodies[2].max_tokens).toBeUndefined();
    expect(bodies[2].temperature).toBe(0.3);
  });
});
