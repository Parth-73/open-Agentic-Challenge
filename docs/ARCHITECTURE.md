# Architecture: Open Agentic DAG Studio

## Why This Architecture
To satisfy the **Open Agentic Web Challenge** specification:
1. **Browser-Native Execution:** All agent orchestration runs client-side in the browser.
   The public runtime at `/runtime/browser-runtime.js` is bundled by
   `scripts/build-runtime.mjs` from the single TypeScript source
   `src/runtime/networkRuntime.ts`, so the standalone site runtime and the
   workbench runtime share the same semantics (topological ordering, timeouts,
   relative URL resolution, NVIDIA proxy routing).
2. **Conforming Discovery:** Public `/agent-manifest.json` and `/networks/*.network.json` files describe all available agent networks.
3. **BYOK:** Users supply their own keys (Mozilla Otari, OpenRouter, NVIDIA NIM, Ollama, OpenAI-compatible). By default keys persist in `localStorage`; unchecking "Remember key" keeps the key in `sessionStorage` only (cleared when the tab closes). Keys are validated on load and sent only to the selected provider.

## Core Layers
1. **Visual DAG Canvas (`React Flow` + `dagre`):** Auto-layouts typed nodes (`trigger`, `data_fetch`, `peer_agentic_site`, `causal_agent`, `loop`, `gate`, `output`) generated from natural language or templates.
2. **Spec Compiler (`src/compiler/specCompiler.ts`):** Deterministically compiles the visual DAG into valid `agent-manifest.json` and `.network.json`.
3. **Schema Validation (`src/compiler/parseDag.ts`):** Sanitizes persisted workspaces, imported network JSON, and LLM-generated DAGs (drops dangling edges, duplicate ids, unknown node kinds; coerces bad fields).
4. **DAG History Reducer (`src/state/dagHistory.ts`):** Pure reducer owning the active DAG plus bounded undo/redo stacks; UI state updates are side-effect free.
5. **Execution Engine (`src/runtime/browserRunner.ts`):** Runs independent branches concurrently, propagates failures to all downstream dependents (marked failed/skipped instead of stuck queued), detects cycles, and honors abort signals and per-request timeouts. `gate` nodes block downstream execution unless `gateApproved` is true; `loop` nodes repeat up to `maxIterations` (1–5) with feedback from the previous iteration and stop early when output stabilizes; node-level `retries` (0–3) retry transient network/timeout/HTTP 429/5xx failures with backoff while 4xx auth errors and gate blocks are never retried (`ByokRequestError` carries retryability). Token usage from provider `usage` fields is parsed by `callByokChatWithUsage` / the standalone runtime / the exported runner and aggregated per node (`NodeRunLog.tokens`, `NetworkTraceEntry.tokens`) and per run (`NetworkRunResult.totalTokens`). `src/runtime/pricing.ts` maps known model identifiers to per-million list prices for estimated USD cost (unknown models are not estimated); prompt/completion counts and cost flow into logs/traces and UI. `src/utils/runReport.ts` builds JSON/Markdown run reports from logs. `src/utils/shareLink.ts` encodes DAG + layout + run input into UTF-8 base64url `#ws=` links (size-capped, sanitized on decode), hydrated once on startup by `useDagWorkspace`. Data-fetch and peer-manifest fetches in the workbench runner honor node retry counts for transient HTTP/network failures, and peer manifests are normalized via `normalizeManifest`. `callByokChatWithUsage` optionally requests SSE streaming (`stream: true`, `stream_options.include_usage`) and emits token deltas to `onToken`, falling back to JSON when a server ignores streaming; `useDagWorkspace` throttles live node-output updates to ~100ms. `src/utils/runDiff.ts` compares runs by node (status transitions, output changes, duration/token/cost deltas) and `src/utils/runAnalytics.ts` aggregates cross-run success rates, averages, retries, and slowest/most-failed nodes for `AirflowRunGrid`. Peer Explorer uses `src/utils/dagDiff.ts` to preview added/removed/changed nodes and edge deltas against the current canvas before an explicit import confirmation. Workspace state is stored as a versioned `v2` snapshot (`src/utils/workspaceStorage.ts`) with validation and legacy `v1` migration; the same snapshot format backs `Export Workspace` downloads, and Sidebar import auto-detects workspace snapshots vs network bundles. Per-node `modelOverride`/`temperature`/`maxTokens` are sanitized/clamped, compiled to `model`/`temperature`/`max_tokens`, forwarded by all three runtimes, and used for per-node pricing. Peer discovery helpers (`src/runtime/peerDiscovery.ts`) load and normalize remote manifests/networks, and `networkToDag.ts` converts them to canvas DAGs for the Peer Agentic Site Explorer modal. `src/utils/runHistory.ts` sanitizes and persists run history; `src/utils/runHistoryBundle.ts` exports/imports versioned, size-capped, deduped run-history bundles. `src/compiler/diagnostics.ts` computes static DAG diagnostics (cycle nodes, unreachable/isolated/dead-end warnings, unapproved gates, fan-out, critical path, and worst-case LLM calls excluding blocked gate subtrees) rendered in the Diagnostics tab.
6. **Fetch Timeouts (`src/runtime/fetchTimeout.ts`):** Shared `fetchWithTimeout` helper used by the workbench runner, BYOK client, and standalone runtime.
7. **CORS Edge Proxy (`api/nvidia/[...path].ts`):** Vercel Edge Function with a path/method allowlist, 1 MB body cap, and rate-limit header forwarding. Vite dev proxy mirrors this at `/nvidia-api`.
8. **Airflow-Style Run Inspector:** Displays per-node run status (`queued`, `running`, `success`, `failed`) and 1st/2nd-order causal outputs. Run history is validated on load and write failures are tolerated.
9. **Standalone HTML Export (`src/utils/exportStandaloneHtml.ts`):** Embeds the compiled network plus a runner that executes the network against an OpenAI-compatible BYOK endpoint or falls back to an offline demo.

## Built-in Showcase Templates
- `causal-watcher`: Live Event & Causal Market/Price Tracker.
- `resource-os`: Decentralised ResourceOS Coordinator querying peer agentic sites.
- `price-tracker`: Flight & Rent Price Watcher.

## Local Verification
- `npm test` — Vitest suite covering compiler, parser, reducer, runtimes, BYOK, edge proxy, layout, and standalone export.
- `npm run build` — rebuilds `public/runtime/browser-runtime.js`, type-checks, and bundles the app with vendor chunk splitting.
- `npm run build:runtime` — regenerates only the public standalone runtime bundle.
