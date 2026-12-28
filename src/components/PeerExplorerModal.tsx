import { useState } from "react";
import { Globe, Play, Download, RefreshCw } from "lucide-react";
import type { ByokConfig } from "../runtime/byok";
import type { AgentManifest, NetworkRunResult } from "../runtime/networkRuntime";
import { runAgentNetwork } from "../runtime/networkRuntime";
import { formatUsd } from "../runtime/pricing";
import { fetchPeerManifest, fetchPeerNetwork, resolvePeerUrl } from "../runtime/peerDiscovery";
import type { NetworkDagInput } from "../utils/networkToDag";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";

interface PeerExplorerModalProps {
  byok: ByokConfig;
  onImportNetwork: (network: NetworkDagInput) => boolean;
  onClose: () => void;
}

export function PeerExplorerModal({ byok, onImportNetwork, onClose }: PeerExplorerModalProps) {
  const [manifestUrl, setManifestUrl] = useState("/agent-manifest.json");
  const [manifest, setManifest] = useState<AgentManifest | null>(null);
  const [resolvedManifestUrl, setResolvedManifestUrl] = useState("");
  const [prompt, setPrompt] = useState(
    "Summarize the capabilities of this network and recommend next steps."
  );
  const [loadingManifest, setLoadingManifest] = useState(false);
  const [busyNetworkId, setBusyNetworkId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [runResult, setRunResult] = useState<NetworkRunResult | null>(null);

  const handleLoadManifest = async () => {
    setLoadingManifest(true);
    setError(null);
    setNotice(null);
    setRunResult(null);
    setManifest(null);
    try {
      const resolved = resolvePeerUrl(manifestUrl);
      const nextManifest = await fetchPeerManifest(manifestUrl);
      setManifest(nextManifest);
      setResolvedManifestUrl(resolved);
      if ((nextManifest.networks ?? []).length === 0) {
        setError("Manifest loaded, but it declares no networks.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load manifest");
    } finally {
      setLoadingManifest(false);
    }
  };

  const handleImportNetwork = async (networkId: string) => {
    setBusyNetworkId(networkId);
    setError(null);
    setNotice(null);
    try {
      const { network } = await fetchPeerNetwork(manifestUrl, networkId);
      const imported = onImportNetwork(network);
      if (!imported) {
        setError(`Network "${networkId}" could not be imported (no usable agents).`);
        return;
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to import network");
    } finally {
      setBusyNetworkId(null);
    }
  };

  const handleRunNetwork = async (networkId: string) => {
    setBusyNetworkId(networkId);
    setError(null);
    setNotice(null);
    setRunResult(null);
    try {
      const result = await runAgentNetwork(manifestUrl, prompt, byok, networkId);
      setRunResult(result);
      setNotice(
        `Executed "${result.network}" on ${result.site} (${result.trace.length} agent(s)${
          result.totalTokens !== undefined ? `, ${result.totalTokens} tokens` : ""
        }${result.totalCostUsd !== undefined ? `, est. ${formatUsd(result.totalCostUsd)}` : ""}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to run network");
    } finally {
      setBusyNetworkId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-sm border-2 border-zinc-500 bg-[#1A1A1E] p-5 space-y-4 shadow-[6px_6px_0px_#09090b]">
        <div className="flex items-center justify-between border-b-2 border-zinc-700 pb-3">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-fuchsia-400" />
            <div>
              <h2 className="text-sm font-bold text-zinc-100">Peer Agentic Site Explorer</h2>
              <p className="text-[11px] text-zinc-400">
                Discover a peer&apos;s <span className="font-mono">agent-manifest.json</span>, import
                its networks onto the canvas, or run them directly.
              </p>
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-zinc-200" htmlFor="peer-manifest-url">
            Peer Manifest URL
          </label>
          <div className="flex gap-2">
            <Input
              id="peer-manifest-url"
              value={manifestUrl}
              onChange={(e) => setManifestUrl(e.target.value)}
              placeholder="https://peer-site.example/agent-manifest.json"
              className="font-mono text-[11px]"
            />
            <Button variant="purple" disabled={loadingManifest || !manifestUrl.trim()} onClick={handleLoadManifest}>
              {loadingManifest ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Globe className="w-3.5 h-3.5" />
              )}
              {loadingManifest ? "Loading..." : "Load Manifest"}
            </Button>
          </div>
          {resolvedManifestUrl && (
            <p className="text-[10px] font-mono text-zinc-500 break-all">{resolvedManifestUrl}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-zinc-200" htmlFor="peer-run-prompt">
            Run Prompt (used by &ldquo;Run&rdquo;)
          </label>
          <Textarea
            id="peer-run-prompt"
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask the peer network to perform a task..."
          />
        </div>

        {error && (
          <div className="rounded-sm border-2 border-rose-500 bg-rose-950/50 px-2.5 py-2 text-[11px] font-mono break-words text-rose-200">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-sm border-2 border-lime-500 bg-lime-950/50 px-2.5 py-2 text-[11px] font-mono break-words text-lime-200">
            {notice}
          </div>
        )}

        {manifest && (
          <div className="space-y-2">
            <div className="text-xs text-zinc-300">
              <span className="font-bold text-zinc-100">{manifest.site_name ?? "Unnamed site"}</span>
              {manifest.spec_version ? (
                <span className="ml-2 font-mono text-[10px] text-zinc-500">
                  spec {manifest.spec_version}
                </span>
              ) : null}
            </div>
            {(manifest.networks ?? []).map((network) => {
              const busy = busyNetworkId === network.id;
              return (
                <div
                  key={network.id}
                  className="rounded-sm border-2 border-zinc-700 bg-[#121215] p-3 space-y-2"
                >
                  <div>
                    <div className="text-xs font-semibold text-zinc-100">{network.id}</div>
                    <div className="text-[11px] font-mono text-zinc-500">{network.network_file}</div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => handleImportNetwork(network.id)}
                    >
                      <Download className="w-3.5 h-3.5" />
                      Import to Canvas
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => handleRunNetwork(network.id)}
                    >
                      <Play className="w-3.5 h-3.5" />
                      {busy ? "Working..." : "Run Network"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {runResult && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-zinc-200">Execution Trace</h3>
            {runResult.trace.map((entry) => (
              <div
                key={entry.agentId}
                className="rounded-sm border border-zinc-700 bg-[#121215] p-2 space-y-1"
              >
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-fuchsia-300">
                    {entry.agentId}
                    {entry.kind ? ` (${entry.kind})` : ""}
                  </span>
                  <span className="text-zinc-500">
                    {entry.durationMs}ms
                    {entry.tokens !== undefined ? ` · ${entry.tokens} tok` : ""}
                    {entry.costUsd !== undefined ? ` · ${formatUsd(entry.costUsd)}` : ""}
                  </span>
                </div>
                <pre className="text-[11px] text-zinc-300 whitespace-pre-wrap break-words">
                  {entry.output}
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
