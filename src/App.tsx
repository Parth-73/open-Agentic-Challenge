import { useState } from "react";

const TEMPLATES = [
  {
    id: "causal-watcher",
    title: "Live Event & Causal Market Tracker",
    summary: "Tracks public events, computes 1st & 2nd order impacts, and updates predictions in-browser.",
  },
  {
    id: "resource-os",
    title: "ResourceOS Coordinator",
    summary: "Discovers and coordinates independent agentic resource-provider websites via URL.",
  },
] as const;

export default function App() {
  const [selectedTemplate, setSelectedTemplate] = useState<string>(TEMPLATES[0].id);
  const [prompt, setPrompt] = useState("");

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 px-6 py-4 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold">Open Agentic DAG Studio</h1>
          <p className="text-xs text-slate-400">
            Browser-native agentic workflow builder &amp; Open Agentic Web spec compiler
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <a href="/agent-manifest.json" className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700">
            agent-manifest.json
          </a>
          <button
            type="button"
            className="px-3 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 font-medium"
          >
            BYOK Settings
          </button>
        </div>
      </header>

      <main className="flex-1 grid grid-cols-1 lg:grid-cols-4">
        <aside className="border-r border-slate-800 p-4 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">
              Natural Language Goal
            </label>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. Watch semiconductor news, analyze 1st & 2nd order effects on NVDA..."
              className="w-full h-24 rounded bg-slate-900 border border-slate-700 p-2 text-sm"
            />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-400">Starter Templates</p>
            {TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setSelectedTemplate(tpl.id)}
                className={`w-full text-left p-3 rounded border text-xs ${
                  selectedTemplate === tpl.id
                    ? "border-indigo-500 bg-indigo-950/40"
                    : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
                }`}
              >
                <div className="font-medium text-slate-200">{tpl.title}</div>
                <div className="text-slate-400 mt-1">{tpl.summary}</div>
              </button>
            ))}
          </div>
        </aside>

        <section className="lg:col-span-3 flex items-center justify-center p-8">
          <div className="max-w-lg text-center space-y-2 border border-dashed border-slate-800 rounded-xl p-8">
            <p className="text-sm font-medium text-slate-200">
              React Flow Canvas &amp; Airflow Run Inspector Placeholder
            </p>
            <p className="text-xs text-slate-400">
              Active template: <span className="text-indigo-400 font-mono">{selectedTemplate}</span>
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
