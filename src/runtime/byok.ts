import { DEFAULT_FETCH_TIMEOUT_MS, fetchWithTimeout } from "./fetchTimeout";

export type ByokProvider = "demo" | "nvidia" | "otari" | "openrouter" | "openai" | "ollama";

export class ByokRequestError extends Error {
  status: number;
  retryable: boolean;

  constructor(status: number, message?: string) {
    super(message ?? `LLM request failed (${status})`);
    this.name = "ByokRequestError";
    this.status = status;
    this.retryable = status === 429 || status >= 500;
  }
}

export interface ByokConfig {
  provider: ByokProvider;
  apiKey: string;
  baseUrl: string;
  model: string;
  /** When false, the API key is kept in sessionStorage (cleared when the tab closes). Defaults to true. */
  rememberKey?: boolean;
}

const STORAGE_KEY = "open_agentic_dag_byok_v1";
const SESSION_KEY_STORAGE = "open_agentic_dag_byok_session_key_v1";

export const PROVIDER_DEFAULTS: Record<ByokProvider, { baseUrl: string; model: string; label: string }> = {
  demo: {
    baseUrl: "",
    model: "local-simulator",
    label: "Demo Simulator (No Key Required)",
  },
  nvidia: {
    baseUrl: "https://integrate.api.nvidia.com/v1",
    model: "meta/llama-3.1-70b-instruct",
    label: "NVIDIA NIM (BYOK)",
  },
  otari: {
    baseUrl: "https://api.otari.mozilla.ai/v1",
    model: "gpt-4o-mini",
    label: "Mozilla Otari (BYOK)",
  },
  openrouter: {
    baseUrl: "https://openrouter.ai/api/v1",
    model: "meta-llama/llama-3.1-8b-instruct:free",
    label: "OpenRouter (BYOK)",
  },
  openai: {
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    label: "OpenAI-Compatible (BYOK)",
  },
  ollama: {
    baseUrl: "http://localhost:11434/v1",
    model: "llama3.2",
    label: "Local Ollama",
  },
};

export function isByokProvider(value: unknown): value is ByokProvider {
  return typeof value === "string" && value in PROVIDER_DEFAULTS;
}

export function defaultByokConfig(): ByokConfig {
  return {
    provider: "demo",
    apiKey: "",
    baseUrl: PROVIDER_DEFAULTS.demo.baseUrl,
    model: PROVIDER_DEFAULTS.demo.model,
    rememberKey: true,
  };
}

/** Parses and validates persisted BYOK config, falling back to safe defaults. */
export function parseByokConfig(raw: string | null): ByokConfig {
  if (!raw) return defaultByokConfig();
  try {
    const parsed = JSON.parse(raw) as Partial<Record<keyof ByokConfig, unknown>> | null;
    if (!parsed || typeof parsed !== "object") return defaultByokConfig();
    const provider = isByokProvider(parsed.provider) ? parsed.provider : "demo";
    const defaults = PROVIDER_DEFAULTS[provider];
    return {
      provider,
      apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : "",
      baseUrl:
        typeof parsed.baseUrl === "string" && parsed.baseUrl.trim()
          ? parsed.baseUrl.trim()
          : defaults.baseUrl,
      model:
        typeof parsed.model === "string" && parsed.model.trim()
          ? parsed.model.trim()
          : defaults.model,
      rememberKey: parsed.rememberKey !== false,
    };
  } catch {
    return defaultByokConfig();
  }
}

export function loadByokConfig(): ByokConfig {
  try {
    const config = parseByokConfig(localStorage.getItem(STORAGE_KEY));
    if (config.rememberKey === false) {
      try {
        const sessionKey = sessionStorage.getItem(SESSION_KEY_STORAGE);
        if (sessionKey) return { ...config, apiKey: sessionKey };
      } catch {
        // sessionStorage unavailable; keep empty key
      }
    }
    return config;
  } catch {
    return defaultByokConfig();
  }
}

export function saveByokConfig(config: ByokConfig): boolean {
  const remember = config.rememberKey !== false;
  const persisted: ByokConfig = remember ? config : { ...config, apiKey: "" };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
  } catch {
    return false;
  }
  try {
    if (remember) {
      sessionStorage.removeItem(SESSION_KEY_STORAGE);
    } else if (config.apiKey) {
      sessionStorage.setItem(SESSION_KEY_STORAGE, config.apiKey);
    } else {
      sessionStorage.removeItem(SESSION_KEY_STORAGE);
    }
  } catch {
    // sessionStorage unavailable; the key simply won't persist across reloads
  }
  return true;
}

export function resolveChatEndpoint(config: ByokConfig): string {
  const cleanBase = config.baseUrl.trim().replace(/\/+$/, "");
  // Route NVIDIA NIM calls through /nvidia-api (Vite proxy in dev, Vercel Edge in prod) to avoid CORS blocks
  if (
    typeof window !== "undefined" &&
    config.provider === "nvidia" &&
    cleanBase.startsWith("https://integrate.api.nvidia.com")
  ) {
    return "/nvidia-api/chat/completions";
  }
  return `${cleanBase}/chat/completions`;
}

export interface ChatCallOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** When provided, requests an SSE stream and emits incremental content deltas. */
  onToken?: (delta: string) => void;
}

export interface ChatUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens: number;
}

export interface ChatResult {
  content: string;
  usage?: ChatUsage;
}

function parseUsage(raw: unknown): ChatUsage | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const record = raw as Record<string, unknown>;
  const num = (value: unknown): number | undefined =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
  const promptTokens = num(record.prompt_tokens);
  const completionTokens = num(record.completion_tokens);
  const explicitTotal = num(record.total_tokens);
  if (promptTokens === undefined && completionTokens === undefined && explicitTotal === undefined) {
    return undefined;
  }
  const totalTokens =
    explicitTotal !== undefined
      ? explicitTotal
      : (promptTokens ?? 0) + (completionTokens ?? 0);
  return { promptTokens, completionTokens, totalTokens };
}

export async function callByokChatWithUsage(
  config: ByokConfig,
  systemPrompt: string,
  userPrompt: string,
  options: ChatCallOptions = {}
): Promise<ChatResult> {
  if (config.provider === "demo") {
    return {
      content: `[Demo Mode] Processed "${userPrompt.slice(0, 80)}" using node instructions: ${systemPrompt}`,
    };
  }

  const endpoint = resolveChatEndpoint(config);
  if (!/^https?:\/\//i.test(endpoint) && !endpoint.startsWith("/")) {
    throw new Error(`Invalid LLM base URL: "${config.baseUrl}"`);
  }
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (config.apiKey.trim()) {
    headers["Authorization"] = `Bearer ${config.apiKey.trim()}`;
  }

  const wantsStream = typeof options.onToken === "function";
  const requestBody: Record<string, unknown> = {
    model: config.model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    temperature: 0.3,
  };
  if (wantsStream) {
    requestBody.stream = true;
    requestBody.stream_options = { include_usage: true };
  }

  const res = await fetchWithTimeout(
    options.fetchImpl ?? fetch,
    endpoint,
    {
      method: "POST",
      headers,
      body: JSON.stringify(requestBody),
    },
    options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS,
    options.signal
  );

  if (!res.ok) {
    const text = await res.text();
    throw new ByokRequestError(res.status, `LLM request failed (${res.status}): ${text.slice(0, 200)}`);
  }

  const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
  if (wantsStream && contentType.includes("text/event-stream") && res.body) {
    return readSseChatStream(res.body, options.onToken!, options.signal);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: unknown;
  };
  const content = data.choices?.[0]?.message?.content?.trim() ?? "(empty response)";
  const usage = parseUsage(data.usage);
  return usage ? { content, usage } : { content };
}

async function readSseChatStream(
  body: ReadableStream<Uint8Array>,
  onToken: (delta: string) => void,
  signal?: AbortSignal
): Promise<ChatResult> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let usage: ChatUsage | undefined;
  let doneSeen = false;
  let aborted = false;

  const handleLine = (rawLine: string) => {
    if (doneSeen) return;
    const line = rawLine.trim();
    if (!line || line.startsWith(":") || line.startsWith("event:")) return;
    if (!line.startsWith("data:")) return;
    const payload = line.slice(5).trim();
    if (!payload) return;
    if (payload === "[DONE]") {
      doneSeen = true;
      return;
    }
    try {
      const parsed = JSON.parse(payload) as {
        choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
        usage?: unknown;
      };
      const delta =
        parsed.choices?.[0]?.delta?.content ??
        (content.length === 0 ? parsed.choices?.[0]?.message?.content : undefined);
      if (typeof delta === "string" && delta.length > 0) {
        content += delta;
        onToken(delta);
      }
      const nextUsage = parseUsage(parsed.usage);
      if (nextUsage) usage = nextUsage;
    } catch {
      // Ignore malformed SSE chunks; later valid chunks may still arrive.
    }
  };

  const onAbort = () => {
    aborted = true;
    void reader.cancel().catch(() => {});
  };
  signal?.addEventListener("abort", onAbort, { once: true });

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        buffer += decoder.decode(value, { stream: true });
        let newlineIndex = buffer.indexOf("\n");
        while (newlineIndex >= 0) {
          handleLine(buffer.slice(0, newlineIndex));
          buffer = buffer.slice(newlineIndex + 1);
          newlineIndex = buffer.indexOf("\n");
        }
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) handleLine(buffer);
  } finally {
    signal?.removeEventListener("abort", onAbort);
    try {
      reader.releaseLock();
    } catch {
      // Reader may already be released after cancellation.
    }
  }

  if (aborted || signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
  const trimmed = content.trim() || "(empty response)";
  return usage ? { content: trimmed, usage } : { content: trimmed };
}

export async function callByokChat(
  config: ByokConfig,
  systemPrompt: string,
  userPrompt: string,
  options: ChatCallOptions = {}
): Promise<string> {
  const result = await callByokChatWithUsage(config, systemPrompt, userPrompt, options);
  return result.content;
}
