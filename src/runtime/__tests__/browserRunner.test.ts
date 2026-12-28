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

describe("browserRunner hardening", () => {
  const openaiByok: ByokConfig = {
    provider: "openai",
    apiKey: "sk-test",
    baseUrl: "https://api.example.test/v1",
    model: "test-model",
  };

  function llmResponse(content: string): Response {
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }

  function makeChainDag() {
    return {
      id: "chain",
      name: "Chain",
      description: "chain",
      nodes: ["a", "b", "c"].map((id) => ({
        id,
        type: "causal_agent" as const,
        position: { x: 0, y: 0 },
        data: { label: id.toUpperCase(), kind: "causal_agent" as const, instructions: `Step ${id}`, status: "idle" as const },
      })),
      edges: [
        { id: "e1", source: "a", target: "b" },
        { id: "e2", source: "b", target: "c" },
      ],
    };
  }

  it("runs independent branches concurrently", async () => {
    const dag = {
      id: "fan",
      name: "Fan",
      description: "fan",
      nodes: ["root", "left", "right", "join"].map((id) => ({
        id,
        type: id === "root" ? ("trigger" as const) : ("causal_agent" as const),
        position: { x: 0, y: 0 },
        data: { label: id, kind: "causal_agent" as const, instructions: id, status: "idle" as const },
      })),
      edges: [
        { id: "e1", source: "root", target: "left" },
        { id: "e2", source: "root", target: "right" },
        { id: "e3", source: "left", target: "join" },
        { id: "e4", source: "right", target: "join" },
      ],
    };

    let active = 0;
    let maxActive = 0;
    const fetchImpl = (async (_input: string | URL | Request) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 15));
      active -= 1;
      return llmResponse("ok");
    }) as unknown as typeof fetch;

    const logs = await executeDagInBrowser(dag, "go", openaiByok, () => {}, { fetchImpl });

    expect(maxActive).toBeGreaterThanOrEqual(2);
    expect(logs).toHaveLength(4);
    expect(logs.every((l) => l.status === "success")).toBe(true);
    // root runs first, join last
    expect(logs[0].nodeId).toBe("root");
    expect(logs[logs.length - 1].nodeId).toBe("join");
  });

  it("propagates failure to all downstream nodes without executing them", async () => {
    const dag = makeChainDag();
    let calls = 0;
    const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
      calls += 1;
      const body = JSON.parse(String(init?.body));
      const system = body.messages[0].content as string;
      if (system === "Step a") {
        return new Response("boom", { status: 500 });
      }
      return llmResponse("should not happen");
    }) as unknown as typeof fetch;

    const logs = await executeDagInBrowser(dag, "go", openaiByok, () => {}, { fetchImpl });

    expect(calls).toBe(1);
    expect(logs.map((l) => l.status)).toEqual(["failed", "failed", "failed"]);
    expect(logs[1].output).toContain("Skipped: upstream node");
    expect(logs[2].output).toContain("Skipped: upstream node");
  });

  it("aborts pending nodes when the signal is already aborted", async () => {
    const dag = makeChainDag();
    const controller = new AbortController();
    controller.abort();
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return llmResponse("nope");
    }) as unknown as typeof fetch;

    const logs = await executeDagInBrowser(dag, "go", openaiByok, () => {}, {
      fetchImpl,
      signal: controller.signal,
    });

    expect(calls).toBe(0);
    expect(logs.every((l) => l.status === "failed")).toBe(true);
    expect(logs[0].output).toBe("Run aborted.");
  });

  it("fails a node on timeout and skips its downstream", async () => {
    const dag = makeChainDag();
    const fetchImpl = ((_input: string | URL | Request, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    }) as unknown as typeof fetch;

    const logs = await executeDagInBrowser(dag, "go", openaiByok, () => {}, {
      fetchImpl,
      timeoutMs: 10,
    });

    expect(logs[0].status).toBe("failed");
    expect(logs[0].output).toMatch(/timed out/);
    expect(logs[1].output).toContain("Skipped: upstream node");
  });

  it("fails nodes participating in a cycle instead of hanging", async () => {
    const dag = makeChainDag();
    dag.edges.push({ id: "e3", source: "c", target: "a" });
    const fetchImpl = (async () => llmResponse("ok")) as unknown as typeof fetch;

    const logs = await executeDagInBrowser(dag, "go", openaiByok, () => {}, { fetchImpl });

    expect(logs).toHaveLength(3);
    expect(logs.every((l) => l.status === "failed")).toBe(true);
    expect(logs[0].output).toContain("cycle");
  });

  it("sanitizes LLM-generated DAGs (unknown kinds, dangling edges, duplicate ids)", async () => {
    const payload = {
      name: "Generated",
      description: "desc",
      nodes: [
        { id: "start", kind: "trigger", label: "Start", instructions: "Begin" },
        { id: "start", kind: "made_up_kind", label: "Weird" },
        { id: "end", kind: "output" },
      ],
      edges: [
        { source: "start", target: "end", label: "ok" },
        { source: "start", target: "missing" },
        { source: "end", target: "end" },
      ],
    };
    const fetchImpl = (async () =>
      llmResponse(JSON.stringify(payload))) as unknown as typeof fetch;

    const dag = await generateDagFromPrompt("build something", openaiByok, { fetchImpl });

    expect(dag.nodes).toHaveLength(3);
    const ids = dag.nodes.map((n) => n.id);
    expect(new Set(ids).size).toBe(3);
    const coerced = dag.nodes.find((n) => n.data.label === "Weird");
    expect(coerced?.data.kind).toBe("causal_agent");
    expect(dag.nodes.every((n) => n.type === n.data.kind)).toBe(true);
    expect(dag.edges).toHaveLength(1);
    expect(dag.edges[0]).toMatchObject({ source: "start", target: "end" });
  });
});

describe("gate and loop node semantics", () => {
  const openaiByok: ByokConfig = {
    provider: "openai",
    apiKey: "sk-test",
    baseUrl: "https://api.example.test/v1",
    model: "test-model",
  };

  function response(content: string): Response {
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }

  function twoNodeDag(kind: "gate" | "loop", data: Record<string, unknown>) {
    return {
      id: "g",
      name: "G",
      description: "G",
      nodes: [
        {
          id: "first",
          type: kind,
          position: { x: 0, y: 0 },
          data: { label: "First", kind, instructions: "step", status: "idle" as const, ...data },
        },
        {
          id: "second",
          type: "output" as const,
          position: { x: 0, y: 0 },
          data: { label: "Second", kind: "output" as const, instructions: "finish", status: "idle" as const },
        },
      ],
      edges: [{ id: "e", source: "first", target: "second" }],
    };
  }

  it("blocks execution at an unapproved gate and skips downstream", async () => {
    const dag = twoNodeDag("gate", { gateApproved: false });
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return response("ok");
    }) as unknown as typeof fetch;

    const logs = await executeDagInBrowser(dag, "go", openaiByok, () => {}, { fetchImpl });

    expect(calls).toBe(0);
    expect(logs[0].status).toBe("failed");
    expect(logs[0].output).toContain("Approval Gate");
    expect(logs[0].output).toContain("blocked");
    expect(logs[1].status).toBe("failed");
    expect(logs[1].output).toContain("Skipped: upstream node");
  });

  it("treats an undefined gateApproved as blocked", async () => {
    const dag = twoNodeDag("gate", {});
    const fetchImpl = (async () => response("ok")) as unknown as typeof fetch;
    const logs = await executeDagInBrowser(dag, "go", openaiByok, () => {}, { fetchImpl });
    expect(logs[0].status).toBe("failed");
  });

  it("runs an approved gate and continues downstream", async () => {
    const dag = twoNodeDag("gate", { gateApproved: true });
    const prompts: string[] = [];
    const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      prompts.push(body.messages[1].content);
      return response("verified");
    }) as unknown as typeof fetch;

    const logs = await executeDagInBrowser(dag, "go", openaiByok, () => {}, { fetchImpl });

    expect(logs.map((l) => l.status)).toEqual(["success", "success"]);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain("first: verified");
  });

  it("repeats a loop node up to maxIterations and labels iterations", async () => {
    const dag = twoNodeDag("loop", { maxIterations: 3 });
    let firstNodeCalls = 0;
    const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      if (body.messages[0].content === "step") {
        firstNodeCalls += 1;
        return response(`draft-${firstNodeCalls}`);
      }
      return response("done");
    }) as unknown as typeof fetch;

    const logs = await executeDagInBrowser(dag, "go", openaiByok, () => {}, { fetchImpl });

    expect(firstNodeCalls).toBe(3);
    expect(logs[0].status).toBe("success");
    expect(logs[0].output).toContain("[Iteration 1/3]");
    expect(logs[0].output).toContain("[Iteration 3/3]");
    expect(logs[0].output).toContain("draft-3");
  });

  it("stops loop iterations early when output stabilizes and clamps bounds", async () => {
    const dag = twoNodeDag("loop", { maxIterations: 99 });
    let loopCalls = 0;
    const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      if (body.messages[0].content === "step") {
        loopCalls += 1;
        return response("stable");
      }
      return response("done");
    }) as unknown as typeof fetch;

    const logs = await executeDagInBrowser(dag, "go", openaiByok, () => {}, { fetchImpl });

    expect(loopCalls).toBe(2);
    expect(logs[0].output).toContain("[Iteration 1/5]");
    expect(logs[0].output).not.toContain("[Iteration 2/5]");
  });
});

describe("retry policies", () => {
  const openaiByok: ByokConfig = {
    provider: "openai",
    apiKey: "sk-test",
    baseUrl: "https://api.example.test/v1",
    model: "test-model",
  };

  function retryDag(retries: number | undefined) {
    return {
      id: "r",
      name: "R",
      description: "R",
      nodes: [
        {
          id: "only",
          type: "causal_agent" as const,
          position: { x: 0, y: 0 },
          data: {
            label: "Only",
            kind: "causal_agent" as const,
            instructions: "step",
            ...(retries !== undefined ? { retries } : {}),
            status: "idle" as const,
          },
        },
      ],
      edges: [],
    };
  }

  it("retries transient 5xx failures and records attempts", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      if (calls < 3) return new Response("overloaded", { status: 503 });
      return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const logs = await executeDagInBrowser(retryDag(2), "go", openaiByok, () => {}, {
      fetchImpl,
      retryDelayMs: 0,
    });

    expect(calls).toBe(3);
    expect(logs[0].status).toBe("success");
    expect(logs[0].attempts).toBe(3);
    expect(logs[0].output).toBe("ok");
  });

  it("does not retry non-retryable 4xx failures", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return new Response("unauthorized", { status: 401 });
    }) as unknown as typeof fetch;

    const logs = await executeDagInBrowser(retryDag(3), "go", openaiByok, () => {}, {
      fetchImpl,
      retryDelayMs: 0,
    });

    expect(calls).toBe(1);
    expect(logs[0].status).toBe("failed");
    expect(logs[0].attempts).toBe(1);
  });

  it("gives up after exhausting configured retries", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return new Response("still down", { status: 500 });
    }) as unknown as typeof fetch;

    const logs = await executeDagInBrowser(retryDag(2), "go", openaiByok, () => {}, {
      fetchImpl,
      retryDelayMs: 0,
    });

    expect(calls).toBe(3);
    expect(logs[0].status).toBe("failed");
    expect(logs[0].attempts).toBe(3);
  });

  it("does not retry approval gate blocks", async () => {
    let calls = 0;
    const dag = retryDag(3);
    dag.nodes[0] = {
      ...dag.nodes[0],
      type: "gate",
      data: { ...dag.nodes[0].data, kind: "gate", gateApproved: false },
    } as never;
    const fetchImpl = (async () => {
      calls += 1;
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;

    const logs = await executeDagInBrowser(dag, "go", openaiByok, () => {}, {
      fetchImpl,
      retryDelayMs: 0,
    });

    expect(calls).toBe(0);
    expect(logs[0].status).toBe("failed");
    expect(logs[0].attempts).toBe(1);
  });
});

describe("browserRunner token telemetry", () => {
  const byok: ByokConfig = {
    provider: "openai",
    apiKey: "sk-test",
    baseUrl: "https://api.example.test/v1",
    model: "m",
  };

  it("aggregates token usage across loop iterations into the node log", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: `draft-${calls}` } }],
          usage: { total_tokens: 12 },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }) as unknown as typeof fetch;
    const dag = {
      id: "t",
      name: "T",
      description: "T",
      nodes: [
        {
          id: "loop",
          type: "loop" as const,
          position: { x: 0, y: 0 },
          data: {
            label: "Loop",
            kind: "loop" as const,
            instructions: "iterate",
            maxIterations: 3,
            status: "idle" as const,
          },
        },
      ],
      edges: [],
    };
    const logs = await executeDagInBrowser(dag, "q", byok, () => {}, { fetchImpl });
    expect(calls).toBe(3);
    expect(logs[0].tokens).toBe(36);
  });

  it("omits tokens when the provider does not report usage", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "plain" } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as unknown as typeof fetch;
    const dag = {
      id: "t",
      name: "T",
      description: "T",
      edges: [],
      nodes: [
        {
          id: "a",
          type: "causal_agent" as const,
          position: { x: 0, y: 0 },
          data: { label: "A", kind: "causal_agent" as const, instructions: "x", status: "idle" as const },
        },
      ],
    };
    const logs = await executeDagInBrowser(dag, "q", byok, () => {}, { fetchImpl });
    expect(logs[0].tokens).toBeUndefined();
  });
});

describe("browserRunner cost estimation", () => {
  it("records prompt/completion tokens and estimated cost per node", async () => {
    const byok: ByokConfig = {
      provider: "openai",
      apiKey: "sk-test",
      baseUrl: "https://api.example.test/v1",
      model: "gpt-4o-mini",
    };
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "ok" } }],
          usage: { prompt_tokens: 1000, completion_tokens: 500, total_tokens: 1500 },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )) as unknown as typeof fetch;
    const dag = {
      id: "c",
      name: "C",
      description: "C",
      edges: [],
      nodes: [
        {
          id: "a",
          type: "causal_agent" as const,
          position: { x: 0, y: 0 },
          data: { label: "A", kind: "causal_agent" as const, instructions: "x", status: "idle" as const },
        },
      ],
    };
    const logs = await executeDagInBrowser(dag, "q", byok, () => {}, { fetchImpl });
    expect(logs[0].promptTokens).toBe(1000);
    expect(logs[0].completionTokens).toBe(500);
    // 1000 @ 0.15/M + 500 @ 0.60/M = 0.00015 + 0.0003 = 0.00045
    expect(logs[0].costUsd).toBeCloseTo(0.00045, 10);
  });
});

describe("browserRunner auxiliary fetch retries and peer normalization", () => {
  const byok: ByokConfig = {
    provider: "openai",
    apiKey: "sk-test",
    baseUrl: "https://api.example.test/v1",
    model: "m",
  };

  it("retries transient data_fetch failures before feeding payload to the LLM", async () => {
    let dataCalls = 0;
    const prompts: string[] = [];
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === "https://api.example.test/prices.json") {
        dataCalls += 1;
        if (dataCalls === 1) return new Response("busy", { status: 503 });
        return new Response("PRICE=42", { status: 200 });
      }
      const body = JSON.parse(String(init?.body));
      prompts.push(body.messages[1].content);
      return new Response(JSON.stringify({ choices: [{ message: { content: "analyzed" } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;
    const dag = {
      id: "df",
      name: "DF",
      description: "DF",
      edges: [],
      nodes: [
        {
          id: "fetch",
          type: "data_fetch" as const,
          position: { x: 0, y: 0 },
          data: {
            label: "Fetch",
            kind: "data_fetch" as const,
            instructions: "Normalize",
            dataUrl: "https://api.example.test/prices.json",
            retries: 1,
            status: "idle" as const,
          },
        },
      ],
    };
    const logs = await executeDagInBrowser(dag, "q", byok, () => {}, {
      fetchImpl,
      retryDelayMs: 0,
    });
    expect(dataCalls).toBe(2);
    expect(logs[0].status).toBe("success");
    expect(prompts[0]).toContain("PRICE=42");
    expect(logs[0].output).toContain("[Live Data from https://api.example.test/prices.json]");
  });

  it("normalizes peer manifests, lists network ids, and retries 5xx responses", async () => {
    let peerCalls = 0;
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === "https://peer.test/agent-manifest.json") {
        peerCalls += 1;
        if (peerCalls === 1) return new Response("down", { status: 500 });
        return new Response(
          JSON.stringify({
            site_name: "Peer Site",
            networks: [
              { id: "net_one", network_file: "/net_one.json" },
              { id: "broken" },
              "garbage",
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      const body = JSON.parse(String(init?.body));
      expect(body.messages[1].content).toContain("Discovered peer site \"Peer Site\" (1 network(s): net_one).");
      return new Response(JSON.stringify({ choices: [{ message: { content: "done" } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;
    const dag = {
      id: "p",
      name: "P",
      description: "P",
      edges: [],
      nodes: [
        {
          id: "peer",
          type: "peer_agentic_site" as const,
          position: { x: 0, y: 0 },
          data: {
            label: "Peer",
            kind: "peer_agentic_site" as const,
            instructions: "Query peer",
            peerManifestUrl: "https://peer.test/agent-manifest.json",
            retries: 1,
            status: "idle" as const,
          },
        },
      ],
    };
    const logs = await executeDagInBrowser(dag, "q", byok, () => {}, {
      fetchImpl,
      retryDelayMs: 0,
    });
    expect(peerCalls).toBe(2);
    expect(logs[0].status).toBe("success");
    expect(logs[0].output).toContain("Discovered peer site \"Peer Site\"");
  });
});

describe("browserRunner streaming tokens", () => {
  const byok: ByokConfig = {
    provider: "openai",
    apiKey: "sk-test",
    baseUrl: "https://api.example.test/v1",
    model: "m",
  };

  function sse(chunks: string[]): Response {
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

  it("emits incremental deltas with accumulated text for each node", async () => {
    const fetchImpl = (async () =>
      sse([
        'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n',
        "data: [DONE]\n\n",
      ])) as unknown as typeof fetch;
    const events: Array<{ nodeId: string; delta: string; accumulated: string }> = [];
    const dag = {
      id: "s",
      name: "S",
      description: "S",
      edges: [],
      nodes: [
        {
          id: "a",
          type: "causal_agent" as const,
          position: { x: 0, y: 0 },
          data: { label: "A", kind: "causal_agent" as const, instructions: "x", status: "idle" as const },
        },
      ],
    };
    const logs = await executeDagInBrowser(dag, "q", byok, () => {}, {
      fetchImpl,
      onToken: (nodeId, delta, accumulated) => events.push({ nodeId, delta, accumulated }),
    });
    expect(events).toEqual([
      { nodeId: "a", delta: "Hel", accumulated: "Hel" },
      { nodeId: "a", delta: "lo", accumulated: "Hello" },
    ]);
    expect(logs[0].output).toBe("Hello");
    expect(logs[0].status).toBe("success");
  });

  it("resets accumulated streamed text between loop iterations", async () => {
    let call = 0;
    const fetchImpl = (async () => {
      call += 1;
      return sse([
        `data: {"choices":[{"delta":{"content":"iter-${call}"}}]}\n\n`,
        "data: [DONE]\n\n",
      ]);
    }) as unknown as typeof fetch;
    const lasts: string[] = [];
    const dag = {
      id: "l",
      name: "L",
      description: "L",
      edges: [],
      nodes: [
        {
          id: "loop",
          type: "loop" as const,
          position: { x: 0, y: 0 },
          data: {
            label: "Loop",
            kind: "loop" as const,
            instructions: "iterate",
            maxIterations: 2,
            status: "idle" as const,
          },
        },
      ],
    };
    const logs = await executeDagInBrowser(dag, "q", byok, () => {}, {
      fetchImpl,
      onToken: (_nodeId, _delta, accumulated) => lasts.push(accumulated),
    });
    expect(lasts).toEqual(["iter-1", "iter-2"]);
    expect(logs[0].output).toContain("[Iteration 1/2]\niter-1");
    expect(logs[0].output).toContain("[Iteration 2/2]\niter-2");
  });
});

describe("browserRunner per-node LLM tuning", () => {
  const byok: ByokConfig = {
    provider: "openai",
    apiKey: "sk-test",
    baseUrl: "https://api.example.test/v1",
    model: "custom-unknown-model",
  };

  it("forwards model, temperature, and max_tokens overrides and estimates cost with the override model", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "done" } }],
          usage: { prompt_tokens: 1000, completion_tokens: 500, total_tokens: 1500 },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }) as unknown as typeof fetch;
    const dag = {
      id: "t",
      name: "T",
      description: "T",
      edges: [],
      nodes: [
        {
          id: "a",
          type: "causal_agent" as const,
          position: { x: 0, y: 0 },
          data: {
            label: "A",
            kind: "causal_agent" as const,
            instructions: "x",
            status: "idle" as const,
            modelOverride: "gpt-4o-mini",
            temperature: 0.7,
            maxTokens: 200,
          },
        },
      ],
    };
    const logs = await executeDagInBrowser(dag, "q", byok, () => {}, { fetchImpl });
    expect(bodies[0]).toMatchObject({
      model: "gpt-4o-mini",
      temperature: 0.7,
      max_tokens: 200,
    });
    expect(logs[0].costUsd).toBeCloseTo(0.00045, 10);
  });
});
