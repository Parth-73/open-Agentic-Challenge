# Open Agentic DAG Studio
### Browser-Native Visual Agentic Workflow Builder & Open Agentic Web Runtime

> Built for the **Open Agentic Web Challenge** — uniting **ResourceOS** (decentralised resource-provider coordination) and **Causal Market & Price Intelligence** inside a single, browser-native visual DAG studio.

![Open Agentic DAG Studio — Causal Watcher Executed](docs/screenshots/01-causal-watcher-executed.png)

---

## Why This Exists
Traditional agentic apps rely on heavy server-side Python backends. The **Open Agentic Web** requires agents to run **natively in the browser**, publish machine-readable `.json` manifests (`agent-manifest.json` + `.network.json`), support **BYOK** (Bring Your Own Key), and discover/call **peer agentic websites** by URL.

**Open Agentic DAG Studio** is both a **reusable open-source builder** and a **live multi-agent runtime**:
- **Drag-and-Drop Visual DAG Canvas:** 7 typed node primitives (`Trigger`, `Data Fetch`, `Causal Agent`, `Peer Agentic Site`, `Loop`, `Approval Gate`, `Output`) with `dagre` auto-layout (`LR` / `TB`), edge label editing, Undo/Redo (`Ctrl+Z` / `Ctrl+Shift+Z`), and `localStorage` persistence.
- **100% Browser-Native Execution (BYOK):** Topological DAG execution in the browser supporting **NVIDIA NIM** (`nvapi-...` via local Vite proxy + Vercel Edge proxy), **Mozilla Otari**, **OpenRouter**, **OpenAI-compatible**, **Local Ollama**, and an offline **Demo Simulator**—complete with a **Test Connection** ping inside the BYOK modal.
- **Live Data & Watch Mode:** `Data Fetch` nodes pull live JSON/text APIs (including 1-click **CoinGecko** and **HackerNews** presets), and **Watch 30s** mode continuously re-runs the DAG.
- **Airflow-Style Telemetry & Spec Export:** Stage-by-stage **Causal & Output View**, persistent **Airflow Run Grid**, live spec validator (cycle & peer-URL checks), and 1-click export of `agent-manifest.json`, `<id>.network.json`, and standalone `index.html`.

---

## High-Level Design (HLD) & Architecture

```mermaid
flowchart TB
    subgraph UI["1. Visual Workbench (React + Tailwind + React Flow)"]
        direction LR
        PAL["Drag-and-Drop Node Palette"] --> CANVAS["Interactive DAG Canvas + Dagre Auto-Layout"]
        CANVAS --> INSP["Node & Edge Inspector"]
        CANVAS --> DOCK["Bottom Dock: Causal View / Airflow Grid / Spec JSON"]
    end

    subgraph COMP["2. Open Agentic Web Spec Compiler"]
        direction LR
        VAL["validateDagSpec (Cycle & Peer URL Checks)"]
        GEN["compileDagToAgenticSpec"]
        EXP["Export: agent-manifest.json + .network.json + index.html"]
        VAL --> GEN --> EXP
    end

    subgraph RT["3. Browser-Native Runtime & BYOK Layer"]
        direction LR
        RUN["executeDagInBrowser (Topological Runner)"]
        PUB["public/runtime/browser-runtime.js (window.OpenAgenticRuntime)"]
        DATA["Live Data Fetch (JSON/RSS/APIs)"]
        PEER["Peer Agentic Site Discovery (agent-manifest.json)"]
        BYOK["BYOK Router (localStorage): NVIDIA NIM / Otari / OpenRouter / Ollama"]
        RUN --> DATA
        RUN --> PEER
        RUN --> BYOK
    end

    subgraph PROXY["4. Optional CORS Edge Proxy (Dev & Prod)"]
        direction LR
        VITE["Vite Dev Proxy (/nvidia-api)"]
        VERCEL["Vercel Edge Function (api/nvidia/[...path].ts)"]
    end

    UI --> COMP
    UI --> RT
    BYOK -.-> PROXY
```

---

## UML Class & Domain Model

```mermaid
classDiagram
    class AgentDagSpec {
        +string id
        +string name
        +string description
        +AgentDagNode[] nodes
        +AgentDagEdge[] edges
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
        +executeDagInBrowser(dag, input, byok, onStatus) NodeRunLog[]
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
    SpecCompiler ..> AgentDagSpec : compiles & validates
    BrowserRunner ..> AgentDagSpec : executes topologically
    BrowserRunner ..> ByokConfig : invokes LLM
```

---

## Sequential Execution & Peer Discovery Flow

```mermaid
sequenceDiagram
    actor User
    participant Canvas as React Flow Canvas
    participant Runner as BrowserRunner (Topological)
    participant Peer as Peer Site (agent-manifest.json)
    participant LLM as BYOK LLM (NVIDIA NIM / Otari / Demo)
    participant Dock as Causal View & Airflow Grid

    User->>Canvas: Click "Run in Browser" (with Run Input)
    Canvas->>Runner: executeDagInBrowser(activeDag, runInput, byok)
    loop Each node in topological order
        Runner-->>Canvas: onNodeStatus(nodeId, "running")
        alt kind == "peer_agentic_site"
            Runner->>Peer: GET peerManifestUrl
            Peer-->>Runner: site_name & network capabilities
        else kind == "data_fetch"
            Runner->>Peer: GET dataUrl (live JSON/text)
            Peer-->>Runner: live payload
        end
        Runner->>LLM: POST /chat/completions (instructions + upstream context)
        LLM-->>Runner: stage analysis output
        Runner-->>Canvas: onNodeStatus(nodeId, "success", output)
    end
    Runner-->>Dock: Save DagRunRecord & render stage cards + Airflow grid
```

---

## Showcase Templates & Screenshots

| Template / Feature | Screenshot |
| :--- | :--- |
| **ResourceOS Coordinator + Node Inspector** — Discover & coordinate peer agentic resource-provider websites via `agent-manifest.json` | ![ResourceOS Inspector](docs/screenshots/02-resource-os-inspector.png) |
| **Airflow-Style Run History Grid** — Track task-by-run status across executions and inspect per-stage timings | ![Airflow Run Grid](docs/screenshots/03-airflow-run-grid.png) |
| **BYOK Settings (NVIDIA NIM)** — Configure `nvapi-...`, Mozilla Otari, OpenRouter, or Ollama in `localStorage` with 1-click connection test | ![BYOK NVIDIA Modal](docs/screenshots/04-byok-nvidia-modal.png) |
| **Vertical (`TB`) Layout + Spec Export** — Toggle horizontal/vertical layout, inspect live spec validation, and export `index.html` | ![Vertical Layout & Spec](docs/screenshots/06-vertical-layout-minimap.png) |

---

## Open Agentic Web MVP Spec Compliance
- **Public Manifest:** [`public/agent-manifest.json`](public/agent-manifest.json)
- **Network Definitions:** [`public/networks/`](public/networks/) (`causal-watcher.network.json`, `resource-os.network.json`, `price-tracker.network.json`)
- **Browser Runtime:** [`public/runtime/browser-runtime.js`](public/runtime/browser-runtime.js) (exposes `window.OpenAgenticRuntime.runAgentNetwork`)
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

# 4. Build for production
npm run build

# 5. (Optional) Capture fresh documentation screenshots via headless Chromium
uv run --with playwright python3 scripts/capture_screenshots.py
```
