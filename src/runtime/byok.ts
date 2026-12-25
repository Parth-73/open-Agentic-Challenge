export type ByokProvider = "demo" | "nvidia" | "otari" | "openrouter" | "openai" | "ollama";

export interface ByokConfig {
  provider: ByokProvider;
  apiKey: string;
  baseUrl: string;
  model: string;
}

const STORAGE_KEY = "open_agentic_dag_byok_v1";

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

export function loadByokConfig(): ByokConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw) as ByokConfig;
    }
  } catch {
    // Ignore malformed localStorage entries
  }
  return {
    provider: "demo",
    apiKey: "",
    baseUrl: PROVIDER_DEFAULTS.demo.baseUrl,
    model: PROVIDER_DEFAULTS.demo.model,
  };
}

export function saveByokConfig(config: ByokConfig): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
}

function resolveChatEndpoint(config: ByokConfig): string {
  const cleanBase = config.baseUrl.replace(/\/$/, "");
  // In local Vite dev, route NVIDIA NIM calls through /nvidia-api proxy to avoid browser CORS blocks
  if (
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") &&
    config.provider === "nvidia" &&
    cleanBase.startsWith("https://integrate.api.nvidia.com")
  ) {
    return "/nvidia-api/chat/completions";
  }
  return `${cleanBase}/chat/completions`;
}

export async function callByokChat(
  config: ByokConfig,
  systemPrompt: string,
  userPrompt: string
): Promise<string> {
  if (config.provider === "demo") {
    return `[Demo Mode] Processed "${userPrompt.slice(0, 80)}" using node instructions: ${systemPrompt}`;
  }

  const endpoint = resolveChatEndpoint(config);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (config.apiKey.trim()) {
    headers["Authorization"] = `Bearer ${config.apiKey.trim()}`;
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: config.model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.3,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`LLM request failed (${res.status}): ${text.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content?.trim() ?? "(empty response)";
}
