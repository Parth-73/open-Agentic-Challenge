import type { CompiledNetworkJson, CompiledNetworkManifest } from "../compiler/specCompiler";
import { PRICING_RULES } from "../runtime/pricing";

/**
 * Generates a self-contained static HTML page embedding the compiled network
 * and a browser-native Open Agentic Web runner that can execute the network
 * offline or against an OpenAI-compatible BYOK endpoint.
 */
function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const RUNNER_SCRIPT = String.raw`
(function () {
  var bundle = JSON.parse(document.getElementById("agentic-bundle").textContent);
  var agents = bundle.network.agents || {};
  var out = document.getElementById("out");
  var runBtn = document.getElementById("run");
  var PRICING_RULES = __PRICING_RULES__;

  function findPrice(model) {
    if (!model) return null;
    var normalized = String(model).trim().toLowerCase();
    if (!normalized) return null;
    if (normalized.slice(-5) === ":free") return { input: 0, output: 0 };
    var rules = PRICING_RULES.slice().sort(function (a, b) { return b.pattern.length - a.pattern.length; });
    for (var i = 0; i < rules.length; i++) {
      if (normalized.indexOf(rules[i].pattern) >= 0) {
        return { input: rules[i].price.inputPerMillion, output: rules[i].price.outputPerMillion };
      }
    }
    return null;
  }

  function formatUsd(amount) {
    if (!isFinite(amount) || amount <= 0) return "$0.00";
    if (amount < 0.0001) return "$" + amount.toFixed(8);
    if (amount < 0.01) return "$" + amount.toFixed(6);
    if (amount < 1) return "$" + amount.toFixed(4);
    return "$" + amount.toFixed(2);
  }

  function orderAgents() {
    var ids = Object.keys(agents);
    var inDegree = {};
    var dependents = {};
    ids.forEach(function (id) { inDegree[id] = 0; dependents[id] = []; });
    ids.forEach(function (id) {
      (agents[id].downstream || []).forEach(function (target) {
        if (inDegree[target] === undefined || target === id) return;
        dependents[id].push(target);
        inDegree[target] += 1;
      });
    });
    var roots = ids.filter(function (id) { return inDegree[id] === 0; });
    var front = bundle.network.front_agent;
    var queue = roots.indexOf(front) >= 0 ? [front].concat(roots.filter(function (id) { return id !== front; })) : roots;
    var ordered = [];
    var seen = {};
    while (queue.length) {
      var id = queue.shift();
      if (seen[id]) continue;
      seen[id] = true;
      ordered.push(id);
      dependents[id].forEach(function (next) {
        inDegree[next] -= 1;
        if (inDegree[next] === 0) queue.push(next);
      });
    }
    ids.forEach(function (id) { if (!seen[id]) ordered.push(id); });
    return ordered;
  }

  function usageResult(content, usage) {
    var tokens = 0;
    var promptTokens = 0;
    var completionTokens = 0;
    if (usage && typeof usage === "object") {
      var pt = typeof usage.prompt_tokens === "number" && isFinite(usage.prompt_tokens) && usage.prompt_tokens >= 0 ? usage.prompt_tokens : null;
      var ct = typeof usage.completion_tokens === "number" && isFinite(usage.completion_tokens) && usage.completion_tokens >= 0 ? usage.completion_tokens : null;
      promptTokens = pt || 0;
      completionTokens = ct || 0;
      if (typeof usage.total_tokens === "number" && isFinite(usage.total_tokens) && usage.total_tokens >= 0) {
        tokens = usage.total_tokens;
      } else {
        tokens = promptTokens + completionTokens;
      }
    }
    return {
      content: (content || "(empty response)").trim(),
      tokens: tokens,
      promptTokens: promptTokens,
      completionTokens: completionTokens
    };
  }

  async function callLLM(cfg, systemPrompt, userPrompt, onDelta) {
    var endpoint = cfg.baseUrl.trim().replace(/\/+$/, "") + "/chat/completions";
    var headers = { "Content-Type": "application/json" };
    if (cfg.key) headers["Authorization"] = "Bearer " + cfg.key;
    var requestBody = {
      model: cfg.model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      temperature: typeof cfg.temperature === "number" && isFinite(cfg.temperature)
        ? Math.min(2, Math.max(0, cfg.temperature))
        : 0.3
    };
    if (typeof cfg.maxTokens === "number" && isFinite(cfg.maxTokens) && cfg.maxTokens > 0) {
      requestBody.max_tokens = Math.min(32768, Math.max(1, Math.round(cfg.maxTokens)));
    }
    var wantsStream = typeof onDelta === "function";
    if (wantsStream) {
      requestBody.stream = true;
      requestBody.stream_options = { include_usage: true };
    }
    var res = await fetch(endpoint, {
      method: "POST",
      headers: headers,
      body: JSON.stringify(requestBody)
    });
    if (!res.ok) {
      var errorText = await res.text();
      throw new Error("LLM request failed (" + res.status + "): " + errorText.slice(0, 200));
    }
    var contentType = "";
    try {
      contentType = res.headers && res.headers.get ? (res.headers.get("content-type") || "") : "";
    } catch (ignoreHeaders) {}
    contentType = contentType.toLowerCase();
    if (wantsStream && contentType.indexOf("text/event-stream") >= 0 && res.body && res.body.getReader) {
      var reader = res.body.getReader();
      var decoder = new TextDecoder();
      var buffer = "";
      var streamContent = "";
      var streamUsage = null;
      var doneSeen = false;
      var handleLine = function (rawLine) {
        if (doneSeen) return;
        var line = rawLine.trim();
        if (!line || line.charAt(0) === ":" || line.indexOf("event:") === 0) return;
        if (line.indexOf("data:") !== 0) return;
        var payload = line.slice(5).trim();
        if (!payload) return;
        if (payload === "[DONE]") {
          doneSeen = true;
          return;
        }
        try {
          var parsed = JSON.parse(payload);
          var choice = parsed.choices && parsed.choices[0];
          var delta = choice && choice.delta && choice.delta.content;
          if (typeof delta !== "string" && streamContent.length === 0 && choice && choice.message) {
            delta = choice.message.content;
          }
          if (typeof delta === "string" && delta.length > 0) {
            streamContent += delta;
            onDelta(delta, streamContent);
          }
          if (parsed.usage) streamUsage = parsed.usage;
        } catch (ignoreChunk) {}
      };
      for (;;) {
        var readResult = await reader.read();
        if (readResult.done) break;
        if (readResult.value) {
          buffer += decoder.decode(readResult.value, { stream: true });
          var newlineIndex = buffer.indexOf("\n");
          while (newlineIndex >= 0) {
            handleLine(buffer.slice(0, newlineIndex));
            buffer = buffer.slice(newlineIndex + 1);
            newlineIndex = buffer.indexOf("\n");
          }
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) handleLine(buffer);
      return usageResult(streamContent, streamUsage);
    }
    var json = await res.json();
    var choice = json.choices && json.choices[0];
    var content = choice && choice.message && choice.message.content;
    return usageResult(content, json.usage);
  }

  runBtn.onclick = async function () {
    var prompt = document.getElementById("prompt").value || bundle.network.description;
    var key = document.getElementById("key").value.trim();
    var baseUrl = document.getElementById("base-url").value.trim() || "https://api.openai.com/v1";
    var model = document.getElementById("model").value.trim() || "gpt-4o-mini";
    var cfg = { key: key, baseUrl: baseUrl, model: model };
    var ordered = orderAgents();
    var outputs = {};
    var lines = [];
    var totalTokens = 0;
    var totalCostUsd = 0;
    var hasCostEstimate = false;
    var runTokens = 0;
    var runPromptTokens = 0;
    var runCompletionTokens = 0;
    runBtn.disabled = true;
    out.textContent = "Running " + ordered.length + " agent(s)...";
    try {
      for (var i = 0; i < ordered.length; i++) {
        var id = ordered[i];
        var agent = agents[id];
        if (!agent) continue;
        if (agent.kind === "gate" && agent.gate_approved !== true) {
          throw new Error("Approval Gate \"" + id + "\" blocked execution.");
        }
        var livePayload = "";
        if (agent.kind === "data_fetch" && agent.data_url) {
          try {
            var dataRes = await fetch(agent.data_url);
            if (dataRes.ok) {
              var rawData = await dataRes.text();
              livePayload = "[Live Data from " + agent.data_url + "]:\n" + rawData.slice(0, 1500);
            } else {
              livePayload = "[Data Fetch HTTP " + dataRes.status + " from " + agent.data_url + "]";
            }
          } catch (dataErr) {
            livePayload = "[Data Fetch failed for " + agent.data_url + "]";
          }
        }
        var upstream = [];
        Object.keys(agents).forEach(function (source) {
          if ((agents[source].downstream || []).indexOf(id) >= 0 && outputs[source]) {
            upstream.push("[" + source + "]: " + outputs[source]);
          }
        });
        var userPrompt = prompt + (upstream.length ? "\n\nUpstream Context:\n" + upstream.join("\n\n") : "") + (livePayload ? "\n\nFetched Live Payload:\n" + livePayload : "");
        runTokens = 0;
        runPromptTokens = 0;
        runCompletionTokens = 0;
        var agentCfg = {
          key: key,
          baseUrl: baseUrl,
          model: typeof agent.model === "string" && agent.model.trim() ? agent.model.trim() : model,
          temperature: agent.temperature,
          maxTokens: agent.max_tokens
        };
        var produceOnce = async function (promptText) {
          var retries = Math.min(3, Math.max(0, Math.floor(Number(agent.retries) || 0)));
          var attempt = 0;
          for (;;) {
            try {
              if (!key) return "[Offline Demo] " + id + ": " + agent.instructions;
              var llmResult = await callLLM(agentCfg, agent.instructions || id, promptText, function (delta, accumulated) {
                var preview = lines.concat(["[streaming " + id + "]\n" + accumulated]).join("\n\n");
                out.textContent = preview;
              });
              runTokens += llmResult.tokens || 0;
              runPromptTokens += llmResult.promptTokens || 0;
              runCompletionTokens += llmResult.completionTokens || 0;
              return llmResult.content;
            } catch (llmErr) {
              attempt += 1;
              var statusMatch = llmErr && llmErr.message ? llmErr.message.match(/failed \((\d+)\)/) : null;
              var status = statusMatch ? Number(statusMatch[1]) : 0;
              var retryable = !statusMatch || status === 429 || status >= 500;
              if (!retryable || attempt > retries) throw llmErr;
              await new Promise(function (resolve) { setTimeout(resolve, 50 * attempt); });
            }
          }
        };
        var output;
        if (agent.kind === "loop") {
          var maxIterations = Math.min(5, Math.max(1, Math.round(Number(agent.max_iterations) || 2)));
          var parts = [];
          var previous = "";
          for (var iter = 1; iter <= maxIterations; iter++) {
            var loopPrompt = iter === 1 ? userPrompt : userPrompt + "\n\nPrevious iteration output:\n" + previous + "\n\nRefine or continue the solution.";
            var iterationOutput = await produceOnce(loopPrompt);
            if (iter > 1 && iterationOutput === previous) break;
            parts.push("[Iteration " + iter + "/" + maxIterations + "]\n" + iterationOutput);
            previous = iterationOutput;
          }
          output = parts.join("\n\n");
        } else {
          output = await produceOnce(userPrompt);
        }
        if (livePayload) output = livePayload + "\n\n" + output;
        outputs[id] = output;
        totalTokens += runTokens;
        var nodePrice = findPrice(agentCfg.model);
        if (nodePrice && (runTokens > 0 || runPromptTokens > 0 || runCompletionTokens > 0)) {
          var nodeCost = nodePrice.input === 0 && nodePrice.output === 0
            ? 0
            : (runPromptTokens > 0 || runCompletionTokens > 0)
              ? (runPromptTokens / 1000000) * nodePrice.input + (runCompletionTokens / 1000000) * nodePrice.output
              : (runTokens / 1000000) * nodePrice.input;
          totalCostUsd += nodeCost;
          hasCostEstimate = true;
        }
        lines.push("[" + id + "]" + (runTokens > 0 ? " (" + runTokens + " tokens)" : "") + "\n" + output);
        out.textContent = lines.join("\n\n");
      }
      if (totalTokens > 0 || hasCostEstimate) {
        lines.push(
          "Total tokens: " + totalTokens + (hasCostEstimate ? " · est. cost: " + formatUsd(totalCostUsd) : "")
        );
        out.textContent = lines.join("\n\n");
      }
    } catch (err) {
      lines.push("[error] " + (err && err.message ? err.message : String(err)));
      out.textContent = lines.join("\n\n");
    } finally {
      runBtn.disabled = false;
    }
  };
})();
`;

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
    * { box-sizing: border-box; }
    html, body { max-width: 100%; overflow-x: hidden; }
    body { font-family: system-ui, sans-serif; background: #121215; color: #f4f4f5; margin: 0; padding: 24px; }
    .wrap { max-width: 780px; margin: 0 auto; background: #18181b; border: 2px solid #3f3f46; padding: 20px; }
    h1 { margin: 0 0 6px; font-size: 20px; overflow-wrap: anywhere; }
    p { color: #a1a1aa; font-size: 13px; overflow-wrap: anywhere; }
    label { display: block; font-size: 12px; color: #a1a1aa; margin-top: 8px; }
    textarea, input { width: 100%; background: #121215; color: #f4f4f5; border: 2px solid #3f3f46; padding: 8px; margin: 6px 0 4px; font-size: 13px; }
    .row { display: flex; gap: 8px; }
    .row > div { flex: 1; min-width: 0; }
    button { background: #a3e635; color: #09090b; border: 2px solid #bef264; padding: 8px 14px; font-weight: 700; cursor: pointer; margin-top: 12px; }
    button:disabled { opacity: 0.6; cursor: wait; }
    pre { background: #121215; border: 2px solid #27272a; padding: 12px; font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; overflow-x: auto; }
    @media (max-width: 600px) {
      body { padding: 10px; }
      .wrap { padding: 14px; }
      .row { flex-direction: column; gap: 0; }
      textarea, input { font-size: 16px; }
      button { width: 100%; }
      pre { font-size: 11px; padding: 10px; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>${safeName}</h1>
    <p>${safeDesc}</p>
    <label for="prompt">Goal / Query</label>
    <textarea id="prompt" rows="3" placeholder="Enter your query..."></textarea>
    <label for="key">Optional BYOK API Key (leave blank for offline demo summary)</label>
    <input id="key" type="password" placeholder="sk-..." autocomplete="off" />
    <div class="row">
      <div>
        <label for="base-url">OpenAI-compatible Base URL</label>
        <input id="base-url" type="text" value="https://api.openai.com/v1" />
      </div>
      <div>
        <label for="model">Model</label>
        <input id="model" type="text" value="gpt-4o-mini" />
      </div>
    </div>
    <button id="run">Run Agent Network</button>
    <h3>Output</h3>
    <pre id="out">Ready.</pre>
  </div>
  <script type="application/json" id="agentic-bundle">${serialized}</script>
  <script>${RUNNER_SCRIPT.replace("__PRICING_RULES__", JSON.stringify(PRICING_RULES))}</script>
</body>
</html>`;
}
