import { describe, expect, it } from "vitest";
import { callByokChat, PROVIDER_DEFAULTS, resolveChatEndpoint, type ByokConfig } from "../byok";

describe("byok", () => {
  it("returns simulated output in demo mode without network calls", async () => {
    const demo: ByokConfig = {
      provider: "demo",
      apiKey: "",
      baseUrl: "",
      model: "local-simulator",
    };
    const out = await callByokChat(demo, "Analyze impact", "NVDA earnings");
    expect(out).toContain("[Demo Mode]");
    expect(out).toContain("NVDA earnings");
  });

  it("includes NVIDIA NIM provider defaults", () => {
    expect(PROVIDER_DEFAULTS.nvidia.baseUrl).toBe("https://integrate.api.nvidia.com/v1");
    expect(PROVIDER_DEFAULTS.nvidia.model).toBe("meta/llama-3.1-70b-instruct");
  });

  it("resolves OpenRouter endpoint directly", () => {
    const openrouter: ByokConfig = {
      provider: "openrouter",
      apiKey: "sk-test",
      baseUrl: "https://openrouter.ai/api/v1/",
      model: "meta-llama/llama-3.1-8b-instruct:free",
    };
    expect(resolveChatEndpoint(openrouter)).toBe("https://openrouter.ai/api/v1/chat/completions");
  });
});
