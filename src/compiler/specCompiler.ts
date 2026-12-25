import type { AgentDagSpec } from "../types/dag";

export interface CompiledNetworkManifest {
  spec_version: string;
  site_name: string;
  networks: Array<{
    id: string;
    name: string;
    description: string;
    network_file: string;
    front_agent: string;
  }>;
  runtime: string;
  byok_supported: boolean;
}

export interface CompiledNetworkJson {
  id: string;
  name: string;
  description: string;
  front_agent: string;
  agents: Record<
    string,
    {
      instructions: string;
      kind: string;
      tools: string[];
      downstream: string[];
      peer_manifest_url?: string;
    }
  >;
}

/**
 * Compiles a visual DAG specification into Open Agentic Web MVP artifacts
 * (`agent-manifest.json` + `<id>.network.json`).
 */
export function compileDagToAgenticSpec(dag: AgentDagSpec): {
  manifest: CompiledNetworkManifest;
  network: CompiledNetworkJson;
} {
  const downstreamById = new Map<string, string[]>();
  for (const edge of dag.edges) {
    const list = downstreamById.get(edge.source) ?? [];
    list.push(edge.target);
    downstreamById.set(edge.source, list);
  }

  const agents: CompiledNetworkJson["agents"] = {};
  for (const node of dag.nodes) {
    agents[node.id] = {
      instructions: node.data.instructions ?? node.data.label,
      kind: node.data.kind,
      tools: downstreamById.get(node.id) ?? [],
      downstream: downstreamById.get(node.id) ?? [],
      ...(node.data.peerManifestUrl ? { peer_manifest_url: node.data.peerManifestUrl } : {}),
    };
  }

  const frontAgent = dag.nodes[0]?.id ?? "entry";

  return {
    manifest: {
      spec_version: "0.3-mvp",
      site_name: dag.name,
      networks: [
        {
          id: dag.id,
          name: dag.name,
          description: dag.description,
          network_file: `/networks/${dag.id}.network.json`,
          front_agent: frontAgent,
        },
      ],
      runtime: "/runtime/browser-runtime.js",
      byok_supported: true,
    },
    network: {
      id: dag.id,
      name: dag.name,
      description: dag.description,
      front_agent: frontAgent,
      agents,
    },
  };
}
