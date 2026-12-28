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

describe("buildStandaloneHtml runner", () => {
  function setupRunner(html: string, overrides: Record<string, string> = {}) {
    const runnerMatch = html.match(/<script>([\s\S]*?)<\/script>/);
    const bundleMatch = html.match(/id="agentic-bundle">([\s\S]*?)<\/script>/);
    expect(runnerMatch).not.toBeNull();
    expect(bundleMatch).not.toBeNull();

    const values: Record<string, string> = {
      prompt: "explain the event",
      key: "sk-test",
      "base-url": "https://api.example.test/v1",
      model: "test-model",
      ...overrides,
    };
    const out = { textContent: "" };
    const run = { disabled: false, onclick: null as null | (() => Promise<void>) };
    const elements: Record<string, unknown> = {
      "agentic-bundle": { textContent: bundleMatch![1] },
      out,
      run,
      prompt: { value: values.prompt },
      key: { value: values.key },
      "base-url": { value: values["base-url"] },
      model: { value: values.model },
    };
    const doc = { getElementById: (id: string) => elements[id] };

    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const mockFetch = async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({ choices: [{ message: { content: `reply-${calls.length}` } }] }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    new Function("document", "fetch", runnerMatch![1])(doc, mockFetch);
    return { run, out, calls };
  }

  it("executes the network with BYOK credentials from the exported page", async () => {
    const { manifest, network } = compileDagToAgenticSpec(DAG_TEMPLATES[0]);
    const html = buildStandaloneHtml(manifest, network);
    const { run, out, calls } = setupRunner(html);

    expect(run.onclick).toBeTypeOf("function");
    await run.onclick!();

    expect(calls).toHaveLength(network.agents[network.front_agent] ? Object.keys(network.agents).length : 0);
    expect(calls[0].url).toBe("https://api.example.test/v1/chat/completions");
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer sk-test");

    expect(out.textContent).toContain(network.front_agent);
    expect(out.textContent).toContain(`reply-${calls.length}`);
    // Downstream prompts include upstream context
    const lastBody = JSON.parse(String(calls[calls.length - 1].init?.body));
    expect(lastBody.messages[1].content).toContain("Upstream Context:");
    expect(run.disabled).toBe(false);
  });

  it("falls back to offline demo output when no API key is provided", async () => {
    const { manifest, network } = compileDagToAgenticSpec(DAG_TEMPLATES[0]);
    const html = buildStandaloneHtml(manifest, network);
    const { run, out, calls } = setupRunner(html, { key: "" });

    await run.onclick!();

    expect(calls).toHaveLength(0);
    expect(out.textContent).toContain("[Offline Demo]");
  });

  it("reports LLM errors in the output area", async () => {
    const { manifest, network } = compileDagToAgenticSpec(DAG_TEMPLATES[0]);
    const html = buildStandaloneHtml(manifest, network);
    const runnerMatch = html.match(/<script>([\s\S]*?)<\/script>/)!;
    const bundleMatch = html.match(/id="agentic-bundle">([\s\S]*?)<\/script>/)!;
    const out = { textContent: "" };
    const run = { disabled: false, onclick: null as null | (() => Promise<void>) };
    const elements: Record<string, unknown> = {
      "agentic-bundle": { textContent: bundleMatch[1] },
      out,
      run,
      prompt: { value: "x" },
      key: { value: "bad" },
      "base-url": { value: "https://api.example.test/v1" },
      model: { value: "m" },
    };
    const doc = { getElementById: (id: string) => elements[id] };
    const mockFetch = async () => new Response("denied", { status: 401 });
    new Function("document", "fetch", runnerMatch[1])(doc, mockFetch);
    await run.onclick!();
    expect(out.textContent).toContain("[error] LLM request failed (401)");
    expect(run.disabled).toBe(false);
  });
});

describe("standalone runner gate and loop", () => {
  function setupRunner(html: string, overrides: Record<string, string> = {}) {
    const runnerMatch = html.match(/<script>([\s\S]*?)<\/script>/);
    const bundleMatch = html.match(/id="agentic-bundle">([\s\S]*?)<\/script>/);
    const values: Record<string, string> = {
      prompt: "go",
      key: "sk-test",
      "base-url": "https://api.example.test/v1",
      model: "m",
      ...overrides,
    };
    const out = { textContent: "" };
    const run = { disabled: false, onclick: null as null | (() => Promise<void>) };
    const elements: Record<string, unknown> = {
      "agentic-bundle": { textContent: bundleMatch![1] },
      out,
      run,
      prompt: { value: values.prompt },
      key: { value: values.key },
      "base-url": { value: values["base-url"] },
      model: { value: values.model },
    };
    const doc = { getElementById: (id: string) => elements[id] };
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const mockFetch = async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({ choices: [{ message: { content: `reply-${calls.length}` } }] }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };
    new Function("document", "fetch", runnerMatch![1])(doc, mockFetch);
    return { run, out, calls };
  }

  function dagWith(kind: "gate" | "loop", data: Record<string, unknown>) {
    const { manifest, network } = compileDagToAgenticSpec({
      id: "x",
      name: "X",
      description: "X",
      nodes: [
        {
          id: "node",
          type: kind,
          position: { x: 0, y: 0 },
          data: { label: "Node", kind, instructions: "step", status: "idle", ...data },
        } as never,
      ],
      edges: [],
    });
    return buildStandaloneHtml(manifest, network);
  }

  it("blocks an unapproved gate in the exported page", async () => {
    const { run, out, calls } = setupRunner(dagWith("gate", { gateApproved: false }));
    await run.onclick!();
    expect(calls).toHaveLength(0);
    expect(out.textContent).toContain("Approval Gate");
    expect(out.textContent).toContain("blocked");
  });

  it("executes loops with bounded iterations in the exported page", async () => {
    const { run, out, calls } = setupRunner(dagWith("loop", { maxIterations: 3 }));
    await run.onclick!();
    expect(calls).toHaveLength(3);
    expect(out.textContent).toContain("[Iteration 1/3]");
    expect(out.textContent).toContain("[Iteration 3/3]");
  });
});

describe("standalone runner data_fetch", () => {
  it("fetches data_url and includes the payload in output", async () => {
    const { manifest, network } = compileDagToAgenticSpec({
      id: "df",
      name: "DF",
      description: "DF",
      nodes: [
        {
          id: "fetch",
          type: "data_fetch",
          position: { x: 0, y: 0 },
          data: {
            label: "Fetch",
            kind: "data_fetch",
            instructions: "Normalize",
            dataUrl: "https://api.example.test/data.json",
            status: "idle",
          },
        },
      ],
      edges: [],
    });
    const html = buildStandaloneHtml(manifest, network);
    const runnerMatch = html.match(/<script>([\s\S]*?)<\/script>/)!;
    const bundleMatch = html.match(/id="agentic-bundle">([\s\S]*?)<\/script>/)!;
    const out = { textContent: "" };
    const run = { disabled: false, onclick: null as null | (() => Promise<void>) };
    const elements: Record<string, unknown> = {
      "agentic-bundle": { textContent: bundleMatch[1] },
      out,
      run,
      prompt: { value: "q" },
      key: { value: "" },
      "base-url": { value: "https://api.example.test/v1" },
      model: { value: "m" },
    };
    const doc = { getElementById: (id: string) => elements[id] };
    const calls: string[] = [];
    const mockFetch = async (url: string | URL | Request) => {
      calls.push(String(url));
      if (String(url) === "https://api.example.test/data.json") {
        return new Response("LIVE-PAYLOAD", { status: 200 });
      }
      throw new Error(`unexpected ${url}`);
    };
    new Function("document", "fetch", runnerMatch[1])(doc, mockFetch);
    await run.onclick!();

    expect(calls).toContain("https://api.example.test/data.json");
    expect(out.textContent).toContain("LIVE-PAYLOAD");
    expect(out.textContent).toContain("[Offline Demo]");
  });
});

describe("standalone runner retries", () => {
  it("retries transient 503 responses when retries are configured", async () => {
    const { manifest, network } = compileDagToAgenticSpec({
      id: "r",
      name: "R",
      description: "R",
      nodes: [
        {
          id: "a",
          type: "causal_agent",
          position: { x: 0, y: 0 },
          data: {
            label: "A",
            kind: "causal_agent",
            instructions: "step",
            retries: 1,
            status: "idle",
          },
        },
      ],
      edges: [],
    });
    const html = buildStandaloneHtml(manifest, network);
    const runnerMatch = html.match(/<script>([\s\S]*?)<\/script>/)!;
    const bundleMatch = html.match(/id="agentic-bundle">([\s\S]*?)<\/script>/)!;
    const out = { textContent: "" };
    const run = { disabled: false, onclick: null as null | (() => Promise<void>) };
    const elements: Record<string, unknown> = {
      "agentic-bundle": { textContent: bundleMatch[1] },
      out,
      run,
      prompt: { value: "q" },
      key: { value: "sk-test" },
      "base-url": { value: "https://api.example.test/v1" },
      model: { value: "m" },
    };
    const doc = { getElementById: (id: string) => elements[id] };
    let calls = 0;
    const mockFetch = async () => {
      calls += 1;
      if (calls === 1) return new Response("busy", { status: 503 });
      return new Response(JSON.stringify({ choices: [{ message: { content: "recovered" } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
    new Function("document", "fetch", runnerMatch[1])(doc, mockFetch);
    await run.onclick!();
    expect(calls).toBe(2);
    expect(out.textContent).toContain("recovered");
  });
});

describe("standalone runner token telemetry", () => {
  it("reports per-agent and total token usage in the exported page", async () => {
    const { manifest, network } = compileDagToAgenticSpec({
      id: "t",
      name: "T",
      description: "T",
      nodes: [
        {
          id: "a",
          type: "causal_agent",
          position: { x: 0, y: 0 },
          data: { label: "A", kind: "causal_agent", instructions: "step", status: "idle" },
        },
      ],
      edges: [],
    });
    const html = buildStandaloneHtml(manifest, network);
    const runnerMatch = html.match(/<script>([\s\S]*?)<\/script>/)!;
    const bundleMatch = html.match(/id="agentic-bundle">([\s\S]*?)<\/script>/)!;
    const out = { textContent: "" };
    const run = { disabled: false, onclick: null as null | (() => Promise<void>) };
    const elements: Record<string, unknown> = {
      "agentic-bundle": { textContent: bundleMatch[1] },
      out,
      run,
      prompt: { value: "q" },
      key: { value: "sk-test" },
      "base-url": { value: "https://api.example.test/v1" },
      model: { value: "m" },
    };
    const doc = { getElementById: (id: string) => elements[id] };
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "done" } }],
          usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    new Function("document", "fetch", runnerMatch[1])(doc, mockFetch);
    await run.onclick!();
    expect(out.textContent).toContain("[a] (7 tokens)");
    expect(out.textContent).toContain("Total tokens: 7");
  });
});

describe("standalone runner cost estimation", () => {
  it("reports estimated cost for a priced model", async () => {
    const { manifest, network } = compileDagToAgenticSpec({
      id: "c",
      name: "C",
      description: "C",
      nodes: [
        {
          id: "a",
          type: "causal_agent",
          position: { x: 0, y: 0 },
          data: { label: "A", kind: "causal_agent", instructions: "step", status: "idle" },
        },
      ],
      edges: [],
    });
    const html = buildStandaloneHtml(manifest, network);
    const runnerMatch = html.match(/<script>([\s\S]*?)<\/script>/)!;
    const bundleMatch = html.match(/id="agentic-bundle">([\s\S]*?)<\/script>/)!;
    const out = { textContent: "" };
    const run = { disabled: false, onclick: null as null | (() => Promise<void>) };
    const elements: Record<string, unknown> = {
      "agentic-bundle": { textContent: bundleMatch[1] },
      out,
      run,
      prompt: { value: "q" },
      key: { value: "sk-test" },
      "base-url": { value: "https://api.example.test/v1" },
      model: { value: "gpt-4o-mini" },
    };
    const doc = { getElementById: (id: string) => elements[id] };
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "done" } }],
          usage: { prompt_tokens: 1000, completion_tokens: 500, total_tokens: 1500 },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    new Function("document", "fetch", runnerMatch[1])(doc, mockFetch);
    await run.onclick!();
    expect(out.textContent).toContain("Total tokens: 1500");
    expect(out.textContent).toContain("est. cost: $0.000450");
  });
});

describe("standalone runner streaming", () => {
  it("streams SSE responses into live output and final totals", async () => {
    const { manifest, network } = compileDagToAgenticSpec({
      id: "s",
      name: "S",
      description: "S",
      nodes: [
        {
          id: "a",
          type: "causal_agent",
          position: { x: 0, y: 0 },
          data: { label: "A", kind: "causal_agent", instructions: "step", status: "idle" },
        },
      ],
      edges: [],
    });
    const html = buildStandaloneHtml(manifest, network);
    const runnerMatch = html.match(/<script>([\s\S]*?)<\/script>/)!;
    const bundleMatch = html.match(/id="agentic-bundle">([\s\S]*?)<\/script>/)!;
    const out = { textContent: "" };
    const run = { disabled: false, onclick: null as null | (() => Promise<void>) };
    const elements: Record<string, unknown> = {
      "agentic-bundle": { textContent: bundleMatch[1] },
      out,
      run,
      prompt: { value: "q" },
      key: { value: "sk-test" },
      "base-url": { value: "https://api.example.test/v1" },
      model: { value: "gpt-4o-mini" },
    };
    const doc = { getElementById: (id: string) => elements[id] };
    const encoder = new TextEncoder();
    let streamController!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        streamController = controller;
      },
    });
    const mockFetch = async (_input: string | URL | Request, init?: RequestInit) => {
      const bodyJson = JSON.parse(String(init?.body));
      expect(bodyJson.stream).toBe(true);
      return new Response(body, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    };
    new Function("document", "fetch", runnerMatch[1])(doc, mockFetch);
    const runPromise = run.onclick!();
    await new Promise((resolve) => setTimeout(resolve, 0));
    streamController.enqueue(
      encoder.encode('data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n')
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(out.textContent).toContain("[streaming a]");
    expect(out.textContent).toContain("Hel");
    streamController.enqueue(
      encoder.encode(
        'data: {"choices":[{"delta":{"content":"lo"}}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":1000,"completion_tokens":500,"total_tokens":1500}}\n\ndata: [DONE]\n\n'
      )
    );
    streamController.close();
    await runPromise;

    expect(out.textContent).toContain("Hello");
    expect(out.textContent).not.toContain("[streaming a]");
    expect(out.textContent).toContain("Total tokens: 1500");
    expect(out.textContent).toContain("est. cost: $0.000450");
  });
});

describe("standalone runner per-node tuning", () => {
  it("sends per-agent model/temperature/max_tokens overrides and prices cost from the override model", async () => {
    const { manifest, network } = compileDagToAgenticSpec({
      id: "tune",
      name: "Tune",
      description: "Tune",
      nodes: [
        {
          id: "a",
          type: "causal_agent",
          position: { x: 0, y: 0 },
          data: {
            label: "A",
            kind: "causal_agent",
            instructions: "step",
            modelOverride: "gpt-4o-mini",
            temperature: 0.6,
            maxTokens: 300,
            status: "idle",
          },
        },
      ],
      edges: [],
    });
    const html = buildStandaloneHtml(manifest, network);
    const runnerMatch = html.match(/<script>([\s\S]*?)<\/script>/)!;
    const bundleMatch = html.match(/id="agentic-bundle">([\s\S]*?)<\/script>/)!;
    const out = { textContent: "" };
    const run = { disabled: false, onclick: null as null | (() => Promise<void>) };
    const elements: Record<string, unknown> = {
      "agentic-bundle": { textContent: bundleMatch[1] },
      out,
      run,
      prompt: { value: "q" },
      key: { value: "sk-test" },
      "base-url": { value: "https://api.example.test/v1" },
      model: { value: "unknown-global" },
    };
    const doc = { getElementById: (id: string) => elements[id] };
    let seenBody: Record<string, unknown> | null = null;
    const mockFetch = async (_input: string | URL | Request, init?: RequestInit) => {
      seenBody = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "ok" } }],
          usage: { prompt_tokens: 1000, completion_tokens: 500, total_tokens: 1500 },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };
    new Function("document", "fetch", runnerMatch[1])(doc, mockFetch);
    await run.onclick!();
    expect(seenBody).toMatchObject({
      model: "gpt-4o-mini",
      temperature: 0.6,
      max_tokens: 300,
    });
    expect(out.textContent).toContain("est. cost: $0.000450");
  });
});
