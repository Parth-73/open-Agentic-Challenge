<img width="1672" height="941" alt="ResourceOS Agentic Network View" src="https://github.com/user-attachments/assets/dfa429c1-df31-4be0-bcf1-c66f84ef224a" />

# Open Agentic DAG Studio
### Browser-Native Visual Agentic Workflow Builder & Open Agentic Web Runtime

Built for the **Open Agentic Web Challenge**, **Open Agentic DAG Studio** lets anyone turn a natural-language goal into a connected multi-agent DAG, run it **100% in the browser** with Bring-Your-Own-Key (BYOK) LLM routing (**Mozilla Otari**, **OpenRouter**, **OpenAI-compatible**, or **local Ollama**), connect peer agentic websites by URL, and export conforming Open Agentic Web specifications (`agent-manifest.json` + `.network.json`).

---

### Showcase Templates Included
1. **Market & Event Causal Watcher:** Tracks public news/events, analyzes 1st-order and 2nd-order consequences, and produces a directional causal summary.
2. **ResourceOS Coordinator:** Discovers and coordinates independent agentic resource-provider websites (GPUs, labs, 3D printers, CNC machines) via their `agent-manifest.json`, with a human approval gate.
3. **Flight & Rent Price Watcher:** Monitors fare quotes or neighborhood rent trends and outputs buy/wait recommendations.

---

### Open Agentic Web MVP Spec Compliance
- **Public Manifest:** [`public/agent-manifest.json`](public/agent-manifest.json)
- **Network Definitions:** [`public/networks/`](public/networks/) (`causal-watcher.network.json`, `resource-os.network.json`, `price-tracker.network.json`)
- **Browser Runtime:** [`public/runtime/browser-runtime.js`](public/runtime/browser-runtime.js) (exposes `window.OpenAgenticRuntime.runAgentNetwork`)
- **BYOK Support:** Keys are stored strictly in browser `localStorage` via [`src/runtime/byok.ts`](src/runtime/byok.ts)

---

### Quick Start

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (default `http://localhost:5173`):
1. Pick a template or enter a goal and click **Build DAG**.
2. Click any node to edit its instructions, kind, or peer manifest URL, or drag to connect edges.
3. Click **Run in Browser** (works out of the box in Demo mode, or configure **BYOK Keys** for Mozilla Otari / OpenRouter / Ollama).
4. Inspect stage-by-stage results in **Causal & Output View**, run history in **Airflow Run Grid**, or download `agent-manifest.json` and `.network.json` from **Open Agentic Spec (.json)**.

### Production Build

```bash
npm run build
```
