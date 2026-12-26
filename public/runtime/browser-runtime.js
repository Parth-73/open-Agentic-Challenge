/**
 * Browser-Native Runtime for Open Agentic Web MVP Spec.
 * Loads a site's agent-manifest.json and <network>.network.json, then executes
 * the agent graph client-side using BYOK (or demo fallback).
 */
export async function runAgentNetwork(
  manifestUrl,
  inputPrompt,
  byokConfig = { provider: "demo" },
  networkId = null
) {
  const manifestRes = await fetch(manifestUrl);
  if (!manifestRes.ok) {
    throw new Error(`Failed to load agent manifest from ${manifestUrl}`);
  }
  const manifest = await manifestRes.json();
  const networks = manifest.networks ?? [];
  const targetNetworkMeta =
    (networkId ? networks.find((n) => n.id === networkId) : networks[0]) ?? null;

  if (!targetNetworkMeta) {
    throw new Error("No matching network found in agent-manifest.json");
  }

  const netRes = await fetch(targetNetworkMeta.network_file);
  if (!netRes.ok) {
    throw new Error(`Failed to load network file: ${targetNetworkMeta.network_file}`);
  }
  const network = await netRes.json();
  const agents = network.agents ?? {};
  const visited = new Set();
  const queue = [network.front_agent];
  const trace = [];
  let context = String(inputPrompt ?? "");

  while (queue.length > 0) {
    const agentId = queue.shift();
    if (!agentId || visited.has(agentId) || !agents[agentId]) continue;
    visited.add(agentId);

    const agent = agents[agentId];
    let output = "";

    if (agent.peer_manifest_url) {
      try {
        const peerRes = await fetch(agent.peer_manifest_url);
        if (peerRes.ok) {
          const peerManifest = await peerRes.json();
          output += `[Peer: ${peerManifest.site_name ?? agent.peer_manifest_url}] `;
        }
      } catch {
        output += `[Peer unreachable: ${agent.peer_manifest_url}] `;
      }
    }

    if (!byokConfig || byokConfig.provider === "demo" || !byokConfig.baseUrl) {
      output += `[Demo Runtime] ${agentId}: ${agent.instructions}`;
    } else {
      const endpoint = `${byokConfig.baseUrl.replace(/\/$/, "")}/chat/completions`;
      const headers = { "Content-Type": "application/json" };
      if (byokConfig.apiKey) {
        headers["Authorization"] = `Bearer ${byokConfig.apiKey}`;
      }
      const llmRes = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: byokConfig.model,
          messages: [
            { role: "system", content: agent.instructions },
            { role: "user", content: context },
          ],
          temperature: 0.3,
        }),
      });
      if (!llmRes.ok) {
        throw new Error(`BYOK LLM error (${llmRes.status}) at agent "${agentId}"`);
      }
      const llmJson = await llmRes.json();
      output += llmJson.choices?.[0]?.message?.content?.trim() ?? "";
    }

    trace.push({ agentId, kind: agent.kind, output });
    context = `${context}\n\n[${agentId}]: ${output}`;

    for (const nextId of agent.downstream ?? []) {
      if (!visited.has(nextId)) queue.push(nextId);
    }
  }

  return {
    status: "completed",
    site: manifest.site_name,
    network: network.id,
    trace,
    finalOutput: trace[trace.length - 1]?.output ?? "",
  };
}

if (typeof window !== "undefined") {
  window.OpenAgenticRuntime = { runAgentNetwork };
}
