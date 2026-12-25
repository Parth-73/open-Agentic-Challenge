# Architecture: Open Agentic DAG Studio

## Why This Architecture
To satisfy the **Open Agentic Web Challenge** specification:
1. **Browser-Native Execution:** All agent orchestration runs client-side in the browser via `/runtime/browser-runtime.js` (to be backed by `@cognizant-ai-lab/neuro-san` / `nsdeploy`).
2. **Conforming Discovery:** Public `/agent-manifest.json` and `/networks/*.network.json` files describe all available agent networks.
3. **BYOK:** Users supply their own keys in `localStorage` (Mozilla Otari, OpenRouter, Ollama).

## Core Layers
1. **Visual DAG Canvas (`React Flow` + `dagre`):** Auto-layouts typed nodes (`trigger`, `data_fetch`, `peer_agentic_site`, `causal_agent`, `loop`, `gate`, `output`) generated from natural language or templates.
2. **Spec Compiler (`src/compiler/specCompiler.ts`):** Deterministically compiles the visual DAG into valid `agent-manifest.json` and `.network.json`.
3. **Airflow-Style Run Inspector:** Displays per-node run status (`queued`, `running`, `success`, `failed`) and 1st/2nd-order causal outputs.
4. **Built-in Showcase Templates:**
   - `causal-watcher`: Live Event & Causal Market/Price Tracker.
   - `resource-os`: Decentralised ResourceOS Coordinator querying peer agentic sites.
