import { useState } from "react";
import { PROVIDER_DEFAULTS, type ByokConfig, type ByokProvider } from "../runtime/byok";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

interface ByokModalProps {
  config: ByokConfig;
  onSave: (next: ByokConfig) => void;
  onClose: () => void;
}

export function ByokModal({ config, onSave, onClose }: ByokModalProps) {
  const [draft, setDraft] = useState<ByokConfig>(config);

  const handleProviderChange = (provider: ByokProvider) => {
    const defaults = PROVIDER_DEFAULTS[provider];
    setDraft({
      ...draft,
      provider,
      baseUrl: defaults.baseUrl,
      model: defaults.model,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-xl border border-slate-800 bg-[#111722] p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">BYOK LLM &amp; Router Settings</h2>
            <p className="text-[11px] text-slate-400">
              Keys are stored strictly in your browser&apos;s localStorage.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="block text-slate-300 mb-1">Provider</label>
            <select
              value={draft.provider}
              onChange={(e) => handleProviderChange(e.target.value as ByokProvider)}
              className="w-full h-8 rounded-md bg-[#0B0F14] border border-slate-700 px-2.5 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/50"
            >
              {(Object.keys(PROVIDER_DEFAULTS) as ByokProvider[]).map((key) => (
                <option key={key} value={key}>
                  {PROVIDER_DEFAULTS[key].label}
                </option>
              ))}
            </select>
          </div>

          {draft.provider !== "demo" && (
            <>
              <div>
                <label className="block text-slate-300 mb-1">API Base URL</label>
                <Input
                  value={draft.baseUrl}
                  onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                  className="font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-300 mb-1">Model</label>
                <Input
                  value={draft.model}
                  onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                  className="font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-300 mb-1">API Key</label>
                <Input
                  type="password"
                  value={draft.apiKey}
                  onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                  placeholder="sk-..."
                  className="font-mono"
                />
              </div>
            </>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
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
  );
}
