import { describe, expect, it, vi } from "vitest";
import {
  callByokChat,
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
