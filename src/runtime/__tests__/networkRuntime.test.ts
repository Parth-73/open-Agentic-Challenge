import { describe, expect, it, vi } from "vitest";
import { orderAgents, runAgentNetwork, type AgentNetwork } from "../networkRuntime";
import type { ByokConfig } from "../byok";

const NETWORK: AgentNetwork = {
  id: "demo-net",
  name: "Demo",
  front_agent: "a",
  agents: {
    a: { instructions: "Intake", kind: "trigger", downstream: ["b", "c"] },
    b: { instructions: "Left branch", kind: "causal_agent", downstream: ["d"] },
    c: { instructions: "Right branch", kind: "causal_agent", downstream: ["d"] },
    d: { instructions: "Synthesize", kind: "output" },
  },
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("networkRuntime", () => {
  it("orders agents topologically with front_agent first", () => {
    const ordered = orderAgents(NETWORK);
    expect(ordered[0]).toBe("a");
    expect(ordered[ordered.length - 1]).toBe("d");
    expect(ordered.indexOf("b")).toBeLessThan(ordered.indexOf("d"));
    expect(ordered.indexOf("c")).toBeLessThan(ordered.indexOf("d"));
  });

  it("appends cyclic agents instead of hanging", () => {
    const cyclic: AgentNetwork = {
      id: "cycle",
      front_agent: "a",
      agents: {
        a: { instructions: "A", downstream: ["b"] },
        b: { instructions: "B", downstream: ["a"] },
      },
    };
    expect(orderAgents(cyclic).sort()).toEqual(["a", "b"]);
  });

  it("resolves relative network_file against the manifest URL and runs in demo mode", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url === "https://site.test/agent-manifest.json") {
        return jsonResponse({
          site_name: "Peer Site",
          networks: [{ id: "demo-net", network_file: "/networks/demo.network.json" }],
        });
      }
      if (url === "https://site.test/networks/demo.network.json") {
        return jsonResponse(NETWORK);
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as unknown as typeof fetch;

    const result = await runAgentNetwork(
      "https://site.test/agent-manifest.json",
      "hello",
      { provider: "demo" },
      null,
      { fetchImpl }
    );

    expect(result.site).toBe("Peer Site");
    expect(result.trace.map((t) => t.agentId)).toEqual(orderAgents(NETWORK));
    expect(result.trace).toHaveLength(4);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("passes upstream outputs into downstream LLM prompts and uses provider endpoint", async () => {
    const bodies: Array<{ messages: Array<{ role: string; content: string }> }> = [];
    let call = 0;
    const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("/agent-manifest.json")) {
        return jsonResponse({
          site_name: "Local",
          networks: [{ id: "demo-net", network_file: "/demo.network.json" }],
        });
      }
      if (url.endsWith("/demo.network.json")) {
        return jsonResponse({
          id: "demo-net",
          front_agent: "a",
          agents: {
            a: { instructions: "Intake", downstream: ["b"] },
            b: { instructions: "Analyze" },
          },
        });
      }
      if (url === "https://api.example.test/v1/chat/completions") {
        bodies.push(JSON.parse(String(init?.body)));
        call += 1;
        return jsonResponse({
          choices: [{ message: { content: `reply-${call}` } }],
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as unknown as typeof fetch;

    const byok: ByokConfig = {
      provider: "openai",
      apiKey: "sk-test",
      baseUrl: "https://api.example.test/v1",
      model: "test-model",
    };

    const result = await runAgentNetwork("/agent-manifest.json", "question", byok, null, {
      fetchImpl,
    });

    expect(bodies).toHaveLength(2);
    expect(bodies[0].messages[1].content).toContain("question");
    expect(bodies[1].messages[1].content).toContain("[a]: reply-1");
    expect(result.trace[1].output).toBe("reply-2");
    expect(result.finalOutput).toBe("reply-2");
  });

  it("times out hung requests", async () => {
    const fetchImpl = vi.fn((_input: string | URL | Request, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    }) as unknown as typeof fetch;

    await expect(
      runAgentNetwork("/agent-manifest.json", "q", { provider: "demo" }, null, {
        fetchImpl,
        timeoutMs: 10,
      })
    ).rejects.toThrow(/timed out after 10ms/);
  });

  it("throws when no matching network exists in the manifest", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ site_name: "Empty", networks: [] })
    ) as unknown as typeof fetch;

    await expect(
      runAgentNetwork("/agent-manifest.json", "q", { provider: "demo" }, null, { fetchImpl })
    ).rejects.toThrow(/No matching network/);
  });

  it("throws when BYOK LLM returns an error status", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.startsWith("/agent-manifest.json")) {
        return jsonResponse({
          site_name: "Local",
          networks: [{ id: "n", network_file: "/n.network.json" }],
        });
      }
      if (url.endsWith("/n.network.json")) {
        return jsonResponse({
          id: "n",
          front_agent: "a",
          agents: { a: { instructions: "Intake" } },
        });
      }
      return jsonResponse({ error: "bad key" }, 401);
    }) as unknown as typeof fetch;

    const byok: ByokConfig = {
      provider: "openai",
      apiKey: "bad",
      baseUrl: "https://api.example.test/v1",
      model: "m",
    };

    await expect(
      runAgentNetwork("/agent-manifest.json", "q", byok, null, { fetchImpl })
    ).rejects.toThrow(/BYOK LLM error \(401\)/);
  });
});

describe("networkRuntime gate and loop", () => {
  const byok: ByokConfig = {
    provider: "openai",
    apiKey: "sk-test",
    baseUrl: "https://api.example.test/v1",
    model: "m",
  };

  function mockNetworkFetch(agentDefs: AgentNetwork["agents"], llm: typeof fetch) {
    return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === "https://site.test/agent-manifest.json") {
        return jsonResponse({
          site_name: "Site",
          networks: [{ id: "n", network_file: "/n.network.json" }],
        });
      }
      if (url === "https://site.test/n.network.json") {
        return jsonResponse({ id: "n", front_agent: Object.keys(agentDefs)[0], agents: agentDefs });
      }
      return llm(input, init);
    }) as unknown as typeof fetch;
  }

  it("blocks execution at an unapproved gate", async () => {
    const fetchImpl = mockNetworkFetch(
      { g: { instructions: "check", kind: "gate", gate_approved: false } },
      (async () => jsonResponse({})) as unknown as typeof fetch
    );
    await expect(
      runAgentNetwork("https://site.test/agent-manifest.json", "q", byok, null, { fetchImpl })
    ).rejects.toThrow(/Approval Gate "g" blocked/);
  });

  it("passes an approved gate and iterates loop nodes", async () => {
    let loopCalls = 0;
    const llm = (async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      if (body.messages[0].content === "iterate") {
        loopCalls += 1;
        return jsonResponse({ choices: [{ message: { content: `draft-${loopCalls}` } }] });
      }
      return jsonResponse({ choices: [{ message: { content: "verified" } }] });
    }) as unknown as typeof fetch;
    const fetchImpl = mockNetworkFetch(
      {
        g: { instructions: "check", kind: "gate", gate_approved: true, downstream: ["l"] },
        l: { instructions: "iterate", kind: "loop", max_iterations: 3 },
      },
      llm
    );

    const result = await runAgentNetwork(
      "https://site.test/agent-manifest.json",
      "q",
      byok,
      null,
      { fetchImpl }
    );

    expect(loopCalls).toBe(3);
    const loopEntry = result.trace.find((t) => t.agentId === "l");
    expect(loopEntry?.output).toContain("[Iteration 1/3]");
    expect(loopEntry?.output).toContain("[Iteration 3/3]");
    expect(loopEntry?.output).toContain("draft-3");
  });

  it("stops loop iterations early when output stabilizes", async () => {
    let loopCalls = 0;
    const llm = (async () => {
      loopCalls += 1;
      return jsonResponse({ choices: [{ message: { content: "same" } }] });
    }) as unknown as typeof fetch;
    const fetchImpl = mockNetworkFetch(
      { l: { instructions: "iterate", kind: "loop", max_iterations: 5 } },
      llm
    );
    const result = await runAgentNetwork(
      "https://site.test/agent-manifest.json",
      "q",
      byok,
      null,
      { fetchImpl }
    );
    expect(loopCalls).toBe(2);
    expect(result.trace[0].output).toContain("[Iteration 1/5]");
    expect(result.trace[0].output).not.toContain("[Iteration 2/5]");
  });
});

describe("networkRuntime data_fetch", () => {
  it("fetches live data_url and feeds it into the agent prompt and output", async () => {
    const llmPrompts: string[] = [];
    const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === "https://site.test/agent-manifest.json") {
        return jsonResponse({
          site_name: "Site",
          networks: [{ id: "n", network_file: "/n.network.json" }],
        });
      }
      if (url === "https://site.test/n.network.json") {
        return jsonResponse({
          id: "n",
          front_agent: "fetch",
          agents: {
            fetch: {
              instructions: "Normalize prices",
              kind: "data_fetch",
              data_url: "https://api.example.test/prices.json",
              downstream: ["analyze"],
            },
            analyze: { instructions: "Analyze", kind: "causal_agent" },
          },
        });
      }
      if (url === "https://api.example.test/prices.json") {
        return new Response("PRICE=42", { status: 200 });
      }
      const body = JSON.parse(String(init?.body));
      llmPrompts.push(body.messages[1].content);
      return jsonResponse({ choices: [{ message: { content: `analysis-${llmPrompts.length}` } }] });
    }) as unknown as typeof fetch;

    const byok: ByokConfig = {
      provider: "openai",
      apiKey: "k",
      baseUrl: "https://api.example.test/v1",
      model: "m",
    };
    const result = await runAgentNetwork(
      "https://site.test/agent-manifest.json",
      "q",
      byok,
      null,
      { fetchImpl }
    );

    expect(llmPrompts[0]).toContain("PRICE=42");
    expect(llmPrompts[0]).toContain("Fetched Live Payload");
    expect(result.trace[0].output).toContain("[Live Data from https://api.example.test/prices.json]");
    expect(result.trace[0].output).toContain("analysis-1");
    expect(result.trace[1].output).toBe("analysis-2");
  });
});

describe("networkRuntime validation", () => {
  it("normalizes malformed manifests and rejects non-objects", async () => {
    const { normalizeManifest } = await import("../networkRuntime");
    expect(() => normalizeManifest("nope")).toThrow(/Invalid agent-manifest/);
    expect(() => normalizeManifest(null)).toThrow(/Invalid agent-manifest/);
    const manifest = normalizeManifest({
      site_name: "Site",
      networks: [
        { id: "ok", network_file: "/ok.json", extra: true },
        { id: "no-file" },
        { id: 5, network_file: "/bad.json" },
        "garbage",
      ],
    });
    expect(manifest.networks).toEqual([{ id: "ok", network_file: "/ok.json" }]);
  });

  it("normalizes networks, drops invalid agents and dangling downstream refs, and falls back front_agent", async () => {
    const { normalizeNetwork } = await import("../networkRuntime");
    expect(() => normalizeNetwork({ agents: "nope" })).toThrow(/missing agents/);
    expect(() => normalizeNetwork({ agents: {} })).toThrow(/no valid agents/);
    const net = normalizeNetwork({
      id: "n",
      front_agent: "does-not-exist",
      agents: {
        a: { instructions: "A", downstream: ["b", "ghost", "a", 42], tools: ["t", 1] },
        b: "invalid",
        c: { kind: "gate", gate_approved: true, max_iterations: 3 },
      },
    });
    expect(net.front_agent).toBe("a");
    expect(Object.keys(net.agents)).toEqual(["a", "c"]);
    expect(net.agents.a.downstream).toEqual([]);
    expect(net.agents.a.tools).toEqual(["t"]);
    expect(net.agents.c.instructions).toBe("c");
    expect(net.agents.c.gate_approved).toBe(true);
    expect(net.agents.c.max_iterations).toBe(3);
  });

  it("surfaces a clear error when a served network JSON is malformed", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("agent-manifest.json")) {
        return jsonResponse({ site_name: "S", networks: [{ id: "n", network_file: "/n.json" }] });
      }
      return jsonResponse({ id: "n", agents: [] });
    }) as unknown as typeof fetch;

    await expect(
      runAgentNetwork("/agent-manifest.json", "q", { provider: "demo" }, null, { fetchImpl })
    ).rejects.toThrow(/missing agents/);
  });
});

describe("networkRuntime retries", () => {
  function mockFetchWithLlm(networkAgents: AgentNetwork["agents"], llm: typeof fetch) {
    return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/agent-manifest.json")) {
        return jsonResponse({
          site_name: "Site",
          networks: [{ id: "n", network_file: "/n.network.json" }],
        });
      }
      if (url.endsWith("/n.network.json")) {
        return jsonResponse({ id: "n", front_agent: "a", agents: networkAgents });
      }
      return llm(input, init);
    }) as unknown as typeof fetch;
  }

  const byok: ByokConfig = {
    provider: "openai",
    apiKey: "k",
    baseUrl: "https://api.example.test/v1",
    model: "m",
  };

  it("retries transient LLM failures when agent retries are configured", async () => {
    let calls = 0;
    const llm = (async () => {
      calls += 1;
      if (calls === 1) return jsonResponse({ error: "busy" }, 503);
      return jsonResponse({ choices: [{ message: { content: "recovered" } }] });
    }) as unknown as typeof fetch;
    const fetchImpl = mockFetchWithLlm({ a: { instructions: "step", retries: 2 } }, llm);

    const result = await runAgentNetwork(
      "https://site.test/agent-manifest.json",
      "q",
      byok,
      null,
      { fetchImpl, retryDelayMs: 0 }
    );

    expect(calls).toBe(2);
    expect(result.trace[0].output).toBe("recovered");
  });

  it("does not retry 401 errors even when retries are configured", async () => {
    let calls = 0;
    const llm = (async () => {
      calls += 1;
      return jsonResponse({ error: "bad key" }, 401);
    }) as unknown as typeof fetch;
    const fetchImpl = mockFetchWithLlm({ a: { instructions: "step", retries: 3 } }, llm);

    await expect(
      runAgentNetwork("https://site.test/agent-manifest.json", "q", byok, null, {
        fetchImpl,
        retryDelayMs: 0,
      })
    ).rejects.toThrow(/BYOK LLM error \(401\)/);
    expect(calls).toBe(1);
  });
});

describe("networkRuntime token telemetry", () => {
  const byok: ByokConfig = {
    provider: "openai",
    apiKey: "k",
    baseUrl: "https://api.example.test/v1",
    model: "m",
  };

  it("records per-agent and total token usage from provider responses", async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/agent-manifest.json")) {
        return jsonResponse({ networks: [{ id: "n", network_file: "/n.json" }] });
      }
      if (url.endsWith("/n.json")) {
        return jsonResponse({
          id: "n",
          front_agent: "loop",
          agents: {
            loop: { instructions: "iterate", kind: "loop", max_iterations: 2, downstream: ["out"] },
            out: { instructions: "finish", kind: "output" },
          },
        });
      }
      calls += 1;
      return jsonResponse({
        choices: [{ message: { content: `step-${calls}` } }],
        usage: { prompt_tokens: 4, completion_tokens: 6 },
      });
    }) as unknown as typeof fetch;
    const result = await runAgentNetwork(
      "https://site.test/agent-manifest.json",
      "q",
      byok,
      null,
      { fetchImpl }
    );
    expect(calls).toBe(3);
    expect(result.trace[0].tokens).toBe(20);
    expect(result.trace[1].tokens).toBe(10);
    expect(result.totalTokens).toBe(30);
  });
});

describe("networkRuntime cost estimation", () => {
  it("records prompt/completion breakdown and total estimated cost", async () => {
    const byok: ByokConfig = {
      provider: "openai",
      apiKey: "k",
      baseUrl: "https://api.example.test/v1",
      model: "gpt-4o-mini",
    };
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/agent-manifest.json")) {
        return jsonResponse({ networks: [{ id: "n", network_file: "/n.json" }] });
      }
      if (url.endsWith("/n.json")) {
        return jsonResponse({
          id: "n",
          front_agent: "a",
          agents: { a: { instructions: "step" } },
        });
      }
      return jsonResponse({
        choices: [{ message: { content: "ok" } }],
        usage: { prompt_tokens: 1000, completion_tokens: 500, total_tokens: 1500 },
      });
    }) as unknown as typeof fetch;
    const result = await runAgentNetwork(
      "https://site.test/agent-manifest.json",
      "q",
      byok,
      null,
      { fetchImpl }
    );
    expect(result.trace[0].promptTokens).toBe(1000);
    expect(result.trace[0].completionTokens).toBe(500);
    expect(result.trace[0].costUsd).toBeCloseTo(0.00045, 10);
    expect(result.totalCostUsd).toBeCloseTo(0.00045, 10);
  });
});

describe("networkRuntime streaming", () => {
  const byok: ByokConfig = {
    provider: "openai",
    apiKey: "k",
    baseUrl: "https://api.example.test/v1",
    model: "gpt-4o-mini",
  };

  function sseResponse(chunks: string[]): Response {
    const encoder = new TextEncoder();
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
          controller.close();
        },
      }),
      { status: 200, headers: { "content-type": "text/event-stream" } }
    );
  }

  it("streams SSE token deltas from agents and records usage/cost", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/agent-manifest.json")) {
        return jsonResponse({ site_name: "S", networks: [{ id: "n", network_file: "/n.json" }] });
      }
      if (url.endsWith("/n.json")) {
        return jsonResponse({
          id: "n",
          front_agent: "a",
          agents: { a: { instructions: "step" } },
        });
      }
      const body = JSON.parse(String(init?.body));
      expect(body.stream).toBe(true);
      expect(body.stream_options).toEqual({ include_usage: true });
      return sseResponse([
        'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens":1000,"completion_tokens":500,"total_tokens":1500}}\n\ndata: [DONE]\n\n',
      ]);
    }) as unknown as typeof fetch;
    const tokens: Array<{ agentId: string; delta: string; accumulated: string }> = [];
    const result = await runAgentNetwork(
      "https://site.test/agent-manifest.json",
      "q",
      byok,
      null,
      {
        fetchImpl,
        onToken: (agentId, delta, accumulated) => tokens.push({ agentId, delta, accumulated }),
      }
    );
    expect(tokens).toEqual([
      { agentId: "a", delta: "Hel", accumulated: "Hel" },
      { agentId: "a", delta: "lo", accumulated: "Hello" },
    ]);
    expect(result.trace[0].output).toBe("Hello");
    expect(result.trace[0].tokens).toBe(1500);
    expect(result.trace[0].costUsd).toBeCloseTo(0.00045, 10);
  });

  it("falls back to JSON when the server ignores streaming", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/agent-manifest.json")) {
        return jsonResponse({ networks: [{ id: "n", network_file: "/n.json" }] });
      }
      if (url.endsWith("/n.json")) {
        return jsonResponse({ id: "n", front_agent: "a", agents: { a: { instructions: "step" } } });
      }
      return jsonResponse({ choices: [{ message: { content: "plain" } }] });
    }) as unknown as typeof fetch;
    const tokens: string[] = [];
    const result = await runAgentNetwork(
      "https://site.test/agent-manifest.json",
      "q",
      byok,
      null,
      { fetchImpl, onToken: (_id, delta) => tokens.push(delta) }
    );
    expect(tokens).toEqual([]);
    expect(result.trace[0].output).toBe("plain");
  });
});

describe("networkRuntime per-agent LLM tuning", () => {
  it("forwards model/temperature/max_tokens overrides and prices cost from the override model", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/agent-manifest.json")) {
        return jsonResponse({ networks: [{ id: "n", network_file: "/n.json" }] });
      }
      if (url.endsWith("/n.json")) {
        return jsonResponse({
          id: "n",
          front_agent: "a",
          agents: {
            a: {
              instructions: "step",
              model: "  gpt-4o-mini ",
              temperature: 0.9,
              max_tokens: 123.6,
            },
            b: { instructions: "defaults", temperature: 9, max_tokens: 999999 },
          },
        });
      }
      bodies.push(JSON.parse(String(init?.body)));
      return jsonResponse({
        choices: [{ message: { content: "hello" } }],
        usage: { prompt_tokens: 1000, completion_tokens: 500, total_tokens: 1500 },
      });
    }) as unknown as typeof fetch;
    const result = await runAgentNetwork(
      "https://site.test/agent-manifest.json",
      "q",
      { provider: "openai", apiKey: "k", baseUrl: "https://api.example.test/v1", model: "unknown-global" },
      null,
      { fetchImpl }
    );
    expect(bodies[0]).toMatchObject({ model: "gpt-4o-mini", temperature: 0.9, max_tokens: 124 });
    expect(bodies[1]).toMatchObject({ model: "unknown-global", temperature: 2, max_tokens: 32768 });
    expect(result.trace[0].costUsd).toBeCloseTo(0.00045, 10);
    expect(result.trace[1].costUsd).toBeUndefined();
  });

  it("normalizes and clamps tuning fields in network JSON", async () => {
    const { normalizeNetwork } = await import("../networkRuntime");
    const net = normalizeNetwork({
      agents: {
        a: {
          instructions: "x",
          model: "  gpt-4o-mini ",
          temperature: 9,
          max_tokens: 999999,
        },
        b: { instructions: "y", model: "   ", temperature: -2, max_tokens: 0 },
      },
    });
    expect(net.agents.a).toMatchObject({ model: "gpt-4o-mini", temperature: 2, max_tokens: 32768 });
    expect(net.agents.b.model).toBeUndefined();
    expect(net.agents.b.temperature).toBe(0);
    expect(net.agents.b.max_tokens).toBe(1);
  });
});
