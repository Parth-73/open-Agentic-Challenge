import { useEffect, useRef, useState } from "react";
import { callByokChat, PROVIDER_DEFAULTS, type ByokConfig, type ByokProvider } from "../runtime/byok";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

interface ByokModalProps {
  config: ByokConfig;
  onSave: (next: ByokConfig) => void;
  onClose: () => void;
}

export function ByokModal({ config, onSave, onClose }: ByokModalProps) {
  const [draft, setDraft] = useState<ByokConfig>(config);
  const [testStatus, setTestStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const testAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => testAbortRef.current?.abort();
  }, []);

  const handleProviderChange = (provider: ByokProvider) => {
    const defaults = PROVIDER_DEFAULTS[provider];
    setTestStatus(null);
    setDraft({
      ...draft,
      provider,
      baseUrl: defaults.baseUrl,
      model: defaults.model,
    });
  };

  const handleTestKey = async () => {
    testAbortRef.current?.abort();
    const controller = new AbortController();
    testAbortRef.current = controller;
    setTesting(true);
    setTestStatus(null);
    const started = performance.now();
    try {
      const reply = await callByokChat(draft, "Reply with only: OK", "Ping", {
        signal: controller.signal,
        timeoutMs: 15_000,
      });
      const elapsed = Math.round(performance.now() - started);
      setTestStatus({ ok: true, msg: `Connected in ${elapsed}ms: ${reply.slice(0, 60)}` });
    } catch (err) {
      setTestStatus({
        ok: false,
        msg: err instanceof Error ? err.message : "Connection failed",
      });
    } finally {
      if (testAbortRef.current === controller) testAbortRef.current = null;
      setTesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="byok-modal-title"
        className="w-full max-w-md max-h-[calc(100dvh-1rem)] sm:max-h-[90dvh] overflow-y-auto rounded-sm border-2 border-zinc-500 bg-[#1A1A1E] p-4 sm:p-5 space-y-4 shadow-[6px_6px_0px_#09090b]"
      >
        <div className="flex items-start justify-between gap-3 border-b-2 border-zinc-700 pb-3">
          <div className="min-w-0">
            <h2 id="byok-modal-title" className="text-sm font-bold text-zinc-100">
              BYOK LLM &amp; Router Settings
            </h2>
            <p className="text-[11px] text-zinc-400">
              Keys stay in this browser&apos;s localStorage and are sent only to the provider you
              choose. Avoid saving keys on shared machines.
            </p>
          </div>
          <Button variant="ghost" size="sm" className="shrink-0" onClick={onClose}>
            Close
          </Button>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="block text-zinc-200 font-medium mb-1">Provider</label>
            <select
              value={draft.provider}
              onChange={(e) => handleProviderChange(e.target.value as ByokProvider)}
              className="w-full h-8 rounded-sm bg-[#121215] border-2 border-zinc-700 px-2.5 text-xs text-zinc-100 focus:outline-none focus:border-purple-500"
            >
              {(Object.keys(PROVIDER_DEFAULTS) as ByokProvider[]).map((key) => (
                <option key={key} value={key}>
                  {PROVIDER_DEFAULTS[key].label}
                </option>
              ))}
            </select>
          </div>

          {draft.provider === "nvidia" && (
            <div className="rounded-sm border-2 border-lime-500/60 bg-lime-950/40 px-2.5 py-2 text-[11px] text-lime-200">
              Paste your <span className="font-mono font-semibold">nvapi-...</span> key below.
              Automatically routes via <span className="font-mono">/nvidia-api</span> to avoid CORS.
            </div>
          )}

          {draft.provider !== "demo" && (
            <>
              <div>
                <label className="block text-zinc-200 font-medium mb-1">API Base URL</label>
                <Input
                  value={draft.baseUrl}
                  onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                  className="font-mono"
                />
              </div>
              <div>
                <label className="block text-zinc-200 font-medium mb-1">Model</label>
                <Input
                  value={draft.model}
                  onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                  className="font-mono"
                />
              </div>
              <div>
                <label className="block text-zinc-200 font-medium mb-1">API Key</label>
                <Input
                  type="password"
                  value={draft.apiKey}
                  onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                  placeholder={draft.provider === "nvidia" ? "nvapi-..." : "sk-..."}
                  className="font-mono"
                />
                <label className="flex items-start gap-2 mt-1.5 text-[11px] text-zinc-400 cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-0.5 accent-lime-400"
                    checked={draft.rememberKey !== false}
                    onChange={(e) => setDraft({ ...draft, rememberKey: e.target.checked })}
                  />
                  <span>
                    Remember key in this browser (localStorage). Uncheck to keep it for this tab
                    only (sessionStorage, cleared when the tab closes).
                  </span>
                </label>
              </div>
            </>
          )}

          {testStatus && (
            <div
              className={`rounded-sm border-2 px-2.5 py-2 text-[11px] font-mono break-words ${
                testStatus.ok
                  ? "border-lime-500 bg-lime-950/50 text-lime-200"
                  : "border-rose-500 bg-rose-950/50 text-rose-200"
              }`}
            >
              {testStatus.msg}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t-2 border-zinc-700">
          <Button variant="secondary" disabled={testing} onClick={handleTestKey}>
            {testing ? "Testing..." : "Test Connection"}
          </Button>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                onSave(draft);
                onClose();
              }}
            >
              Save Settings
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
