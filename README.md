# Open Agentic DAG Studio
### Browser-Native Visual Agentic Workflow Builder & Open Agentic Web Runtime

> Built for the **Open Agentic Web Challenge** — uniting **ResourceOS** (decentralised resource-provider coordination) and **Causal Market & Price Intelligence** inside a single, browser-native visual DAG studio.

![Open Agentic DAG Studio — Causal Watcher Executed](docs/screenshots/01-causal-watcher-executed.png)

---

## Why This Exists
Traditional agentic apps rely on heavy server-side Python backends. The **Open Agentic Web** requires agents to run **natively in the browser**, publish machine-readable `.json` manifests (`agent-manifest.json` + `.network.json`), support **BYOK** (Bring Your Own Key), and discover/call **peer agentic websites** by URL.

**Open Agentic DAG Studio** is both a **reusable open-source builder** and a **live multi-agent runtime**:
- **Drag-and-Drop Visual DAG Canvas:** 7 typed node primitives (`Trigger`, `Data Fetch`, `Causal Agent`, `Peer Agentic Site`, `Loop`, `Approval Gate`, `Output`) with `dagre` auto-layout (`LR` / `TB`), edge label editing, Undo/Redo (`Ctrl+Z` / `Ctrl+Shift+Z`), and validated `localStorage` persistence. Approval Gates block execution until approved; Loop nodes iterate up to 5 times and stop early when output stabilizes.
- **100% Browser-Native Execution (BYOK):** Topological DAG execution in the browser with concurrent branches, cancelable runs, and timeouts—supporting **NVIDIA NIM** (`nvapi-...` via local Vite proxy + Vercel Edge proxy), **Mozilla Otari**, **OpenRouter**, **OpenAI-compatible**, **Local Ollama**, and an offline **Demo Simulator**—complete with a timed **Test Connection** ping and a tab-only (`sessionStorage`) key option inside the BYOK modal.
- **Peer Agentic Site Explorer & Retries:** Discover any peer's `agent-manifest.json`, inspect its declared networks, import them straight onto the canvas, or run them directly with BYOK and an execution trace. Nodes support configurable retries (0–3) with backoff on transient network/timeout/429/5xx failures; 4xx auth errors and gate blocks are never retried. Token usage reported by OpenAI-compatible providers is aggregated per node and per run across the workbench, causal summary, run grid, peer explorer, and exported HTML page; known models also show prompt/completion breakdowns and estimated USD cost from a built-in pricing table. Run reports can be exported as JSON or Markdown, and workspaces can be shared as `#ws=` links carrying the DAG, layout direction, and run input (validated and sanitized on load). BYOK calls stream OpenAI-compatible SSE responses into live throttled node output; the Airflow run grid adds baseline run diffing plus cross-run analytics (success rates, averages, retries, hotspots); and Peer Explorer previews imports with a DAG diff and explicit confirm step before replacing the canvas. Per-node LLM tuning supports a model override, temperature, and max completion tokens (propagated to the workbench runtime, standalone runtime, exported HTML, and cost estimates). Workspace state is persisted with a versioned `v2` schema (migrating `v1` workspaces) including layout direction and run input, and can be exported/imported as a `.workspace.json` snapshot. Run history can be exported/imported as sanitized JSON bundles. A Diagnostics tab surfaces structural warnings, cycles, blocked gate subtrees, critical path, and a worst-case LLM call estimate built from loop iterations and retries.
- **Responsive Workbench UX:** The layout adapts from ultrawide desktops down to phones: the workflow sidebar becomes an off-canvas drawer below `lg`, the top bar switches to compact icon actions plus an overflow menu on smaller screens, the node inspector becomes an overlay on mobile, the bottom dock collapses and resizes with pointer/touch support, modals cap to the dynamic viewport with scrollable bodies, and exported standalone HTML pages stack their form fields on narrow screens.
- **Live Data & Watch Mode:** `Data Fetch` nodes pull live JSON/text APIs (including 1-click **CoinGecko** and **HackerNews** presets; URLs are compiled into `data_url` for exported networks), and **Watch 30s** mode runs immediately then continuously re-runs the DAG. `Ctrl/Cmd+Enter` runs the active DAG.
- **Airflow-Style Telemetry & Spec Export:** Stage-by-stage **Causal & Output View**, persistent **Airflow Run Grid**, live spec validator (cycle & peer-URL checks), cancelable parallel runs with timeout handling, and 1-click export of `agent-manifest.json`, `<id>.network.json`, and a functional standalone `index.html` (BYOK or offline).

---

## High-Level Design (HLD) & Architecture

```mermaid
flowchart TB
    subgraph UI[Visual Workbench]
        PAL[Drag-and-Drop Node Palette] --> CANVAS[React Flow Canvas and Dagre Layout]
        CANVAS --> INSP[Node and Edge Inspector]
        CANVAS --> DOCK[Bottom Dock: Causal View / Airflow Grid / Spec JSON]
    end

    subgraph COMP[Open Agentic Web Spec Compiler]
        VAL[validateDagSpec: Cycle and Peer URL Checks] --> GEN[compileDagToAgenticSpec]
        GEN --> EXP[Export: manifest.json, network.json, index.html]
    end

    subgraph RT[Browser-Native Runtime and BYOK]
        RUN[executeDagInBrowser: Topological Runner] --> DATA[Live Data Fetch: JSON and RSS]
        RUN --> PEER[Peer Site Discovery: agent-manifest.json]
        RUN --> BYOK[BYOK Router: NVIDIA NIM / Otari / OpenRouter / Ollama]
    end

    subgraph PROXY[CORS Edge Proxy]
        VITE[Vite Dev Proxy]
        VERCEL[Vercel Edge Function]
    end

    CANVAS --> VAL
    CANVAS --> RUN
    BYOK -.-> VITE
    BYOK -.-> VERCEL
```

---

## UML Class & Domain Model

```mermaid
classDiagram
    class AgentDagSpec {
        +string id
        +string name
        +string description
        +List~AgentDagNode~ nodes
        +List~AgentDagEdge~ edges
    }

    class AgentDagNode {
        +string id
        +AgentNodeKind type
        +Position position
        +AgentDagNodeData data
    }

    class AgentDagNodeData {
        +string label
        +AgentNodeKind kind
        +string instructions
        +string peerManifestUrl
        +string dataUrl
        +NodeRunStatus status
        +string lastOutput
    }

    class AgentDagEdge {
        +string id
        +string source
        +string target
        +string label
    }

    class SpecCompiler {
        +validateDagSpec(dag) SpecValidationResult
        +compileDagToAgenticSpec(dag) CompiledBundle
    }

    class BrowserRunner {
        +executeDagInBrowser(dag, input, byok) NodeRunLogList
        +generateDagFromPrompt(prompt, byok) AgentDagSpec
    }

    class ByokConfig {
        +ByokProvider provider
        +string apiKey
        +string baseUrl
        +string model
        +callByokChat(config, sys, user) string
    }

    AgentDagSpec "1" *-- "*" AgentDagNode
    AgentDagSpec "1" *-- "*" AgentDagEdge
    AgentDagNode "1" *-- "1" AgentDagNodeData
    SpecCompiler ..> AgentDagSpec : compiles
    BrowserRunner ..> AgentDagSpec : executes
    BrowserRunner ..> ByokConfig : calls LLM
```

---

## Sequential Execution & Peer Discovery Flow

```mermaid
sequenceDiagram
    actor User
    participant Canvas as React Flow Canvas
    participant Runner as BrowserRunner
    participant Peer as Peer Site or Live API
    participant LLM as BYOK LLM
    participant Dock as Causal View and Airflow Grid

    User->>Canvas: Click Run in Browser
    Canvas->>Runner: executeDagInBrowser(activeDag, runInput, byok)
    loop Each node in topological order
        Runner-->>Canvas: onNodeStatus(nodeId, running)
        alt kind is peer_agentic_site
            Runner->>Peer: GET peerManifestUrl
            Peer-->>Runner: site_name and networks
        else kind is data_fetch
            Runner->>Peer: GET dataUrl
            Peer-->>Runner: live JSON or text payload
        end
        Runner->>LLM: POST chat completions
        LLM-->>Runner: stage analysis output
        Runner-->>Canvas: onNodeStatus(nodeId, success, output)
    end
    Runner-->>Dock: Save DagRunRecord and render outputs
```

---

## Full Feature Showcase (10 Screenshots)

| Feature / Use Case | Screenshot |
| :--- | :--- |
| **1. Causal Market Watcher (Executed)** — Stage-by-stage 1st & 2nd-order outputs with copy buttons | ![Causal Watcher](docs/screenshots/01-causal-watcher-executed.png) |
| **2. ResourceOS Coordinator + Node Inspector** — Query peer agentic websites via `agent-manifest.json` | ![ResourceOS Inspector](docs/screenshots/02-resource-os-inspector.png) |
| **3. Airflow-Style Run History Grid** — Task-by-run status matrix persisted in `localStorage` | ![Airflow Run Grid](docs/screenshots/03-airflow-run-grid.png) |
| **4. BYOK Settings (NVIDIA NIM)** — Configure `nvapi-...`, Otari, OpenRouter, or Ollama + Test Connection | ![BYOK NVIDIA Modal](docs/screenshots/04-byok-nvidia-modal.png) |
| **5. Open Agentic Spec & Validator** — Live cycle/peer validation + download manifest, network, or `index.html` | ![Open Agentic Spec](docs/screenshots/05-open-agentic-spec.png) |
| **6. Vertical (`TB`) Layout + MiniMap** — Switch horizontal/vertical `dagre` layout & toggle MiniMap | ![Vertical Layout](docs/screenshots/06-vertical-layout-minimap.png) |
| **7. Natural-Language DAG Builder** — Type any goal and click **Build DAG** to auto-generate a graph | ![NL DAG Generation](docs/screenshots/07-nl-dag-generation.png) |
| **8. Interactive Edge Label Editor** — Click any edge to rename its label or delete the connection | ![Edge Label Editor](docs/screenshots/08-edge-label-editor.png) |
| **9. Live Data Fetch Presets** — 1-click CoinGecko BTC/ETH & HackerNews APIs fed into downstream agents | ![Data Fetch Presets](docs/screenshots/09-data-fetch-presets.png) |
| **10. Watch Mode (30s Auto-Run)** — Continuous live polling mode for real-time market & price tracking | ![Watch Mode Active](docs/screenshots/10-watch-mode-active.png) |

---

## Open Agentic Web MVP Spec Compliance
- **Public Manifest:** [`public/agent-manifest.json`](public/agent-manifest.json)
- **Network Definitions:** [`public/networks/`](public/networks/) (`causal-watcher.network.json`, `resource-os.network.json`, `price-tracker.network.json`)
- **Browser Runtime:** [`public/runtime/browser-runtime.js`](public/runtime/browser-runtime.js) (exposes `window.OpenAgenticRuntime.runAgentNetwork`; generated from [`src/runtime/networkRuntime.ts`](src/runtime/networkRuntime.ts) via `npm run build:runtime`)
- **BYOK Support:** [`src/runtime/byok.ts`](src/runtime/byok.ts) + CORS proxy ([`vite.config.ts`](vite.config.ts) & [`api/nvidia/[...path].ts`](api/nvidia/%5B...path%5D.ts))

---

## Quick Start, Tests & Screenshot Script

```bash
# 1. Install dependencies
npm install

# 2. Run local dev server
npm run dev

# 3. Run unit test suite (Vitest)
npm test

# 4. Build for production (also regenerates public/runtime/browser-runtime.js)
npm run build

# 5. Capture all 10 documentation screenshots via headless Chromium
uv run --with playwright python3 scripts/capture_screenshots.py
```
