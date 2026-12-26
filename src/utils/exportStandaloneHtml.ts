import type { CompiledNetworkJson, CompiledNetworkManifest } from "../compiler/specCompiler";

/**
 * Generates a self-contained static HTML page embedding the compiled network
 * and a minimal browser-native Open Agentic Web runner.
 */
function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function buildStandaloneHtml(
  manifest: CompiledNetworkManifest,
  network: CompiledNetworkJson
): string {
  const safeName = escapeHtml(network.name);
  const safeDesc = escapeHtml(network.description);
  const serialized = JSON.stringify({ manifest, network }, null, 2).replace(/<\//g, "<\\/");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeName} — Open Agentic Site</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #121215; color: #f4f4f5; margin: 0; padding: 24px; }
    .wrap { max-width: 780px; margin: 0 auto; background: #18181b; border: 2px solid #3f3f46; padding: 20px; }
    h1 { margin: 0 0 6px; font-size: 20px; }
    p { color: #a1a1aa; font-size: 13px; }
    textarea, input { width: 100%; box-sizing: border-box; background: #121215; color: #f4f4f5; border: 2px solid #3f3f46; padding: 8px; margin: 6px 0 12px; font-size: 13px; }
    button { background: #a3e635; color: #09090b; border: 2px solid #bef264; padding: 8px 14px; font-weight: 700; cursor: pointer; }
    pre { background: #121215; border: 2px solid #27272a; padding: 12px; font-size: 12px; white-space: pre-wrap; }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>${safeName}</h1>
    <p>${safeDesc}</p>
    <label>Goal / Query</label>
    <textarea id="prompt" rows="3" placeholder="Enter your query..."></textarea>
    <label>Optional BYOK API Key (OpenAI-compatible / OpenRouter / NVIDIA)</label>
    <input id="key" type="password" placeholder="Leave blank for offline summary" />
    <button id="run">Run Agent Network</button>
    <h3>Output</h3>
    <pre id="out">Ready.</pre>
  </div>
  <script type="application/json" id="agentic-bundle">${serialized}</script>
  <script>
    const bundle = JSON.parse(document.getElementById("agentic-bundle").textContent);
    document.getElementById("run").onclick = async () => {
      const out = document.getElementById("out");
      const prompt = document.getElementById("prompt").value || bundle.network.description;
      const agents = bundle.network.agents;
      const visited = new Set();
      const queue = [bundle.network.front_agent];
      const trace = [];
      while (queue.length) {
        const id = queue.shift();
        if (!id || visited.has(id) || !agents[id]) continue;
        visited.add(id);
        trace.push("[" + id + "] " + agents[id].instructions + " -> input: " + prompt);
        (agents[id].downstream || []).forEach((d) => queue.push(d));
      }
      out.textContent = trace.join("\\n\\n");
    };
  </script>
</body>
</html>`;
}
