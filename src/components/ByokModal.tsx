import { useState } from "react";
import { PROVIDER_DEFAULTS, type ByokConfig, type ByokProvider } from "../runtime/byok";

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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-md rounded-xl border border-slate-800 bg-slate-900 p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">
            BYOK LLM &amp; Router Settings (Stored Locally)
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-slate-400 hover:text-slate-200"
          >
            Close
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Provider</label>
            <select
              value={draft.provider}
              onChange={(e) => handleProviderChange(e.target.value as ByokProvider)}
              className="w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-2 text-slate-100"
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
                <label className="block text-slate-400 mb-1">API Base URL</label>
                <input
                  value={draft.baseUrl}
                  onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                  className="w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-2 font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Model</label>
                <input
                  value={draft.model}
                  onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                  className="w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-2 font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">API Key (localStorage only)</label>
                <input
                  type="password"
                  value={draft.apiKey}
                  onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                  placeholder="sk-..."
                  className="w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-2 font-mono text-slate-100"
                />
              </div>
            </>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded text-xs bg-slate-800 hover:bg-slate-700"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
            className="px-3 py-1.5 rounded text-xs bg-indigo-600 hover:bg-indigo-500 font-medium"
          >
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}
