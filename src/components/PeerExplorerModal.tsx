import { useState } from "react";
import { Globe, Play, Download, RefreshCw } from "lucide-react";
import type { ByokConfig } from "../runtime/byok";
import type { AgentManifest, NetworkRunResult } from "../runtime/networkRuntime";
import { runAgentNetwork } from "../runtime/networkRuntime";
import { formatUsd } from "../runtime/pricing";
import { fetchPeerManifest, fetchPeerNetwork, resolvePeerUrl } from "../runtime/peerDiscovery";
import { networkToDagSpec, type NetworkDagInput } from "../utils/networkToDag";
import { diffDagSpecs, type DagDiff } from "../utils/dagDiff";
import type { AgentDagSpec } from "../types/dag";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";

interface PeerExplorerModalProps {
  byok: ByokConfig;
  currentDag: AgentDagSpec;
  onImportNetwork: (network: NetworkDagInput) => boolean;
  onClose: () => void;
}

export function PeerExplorerModal({
  byok,
  currentDag,
  onImportNetwork,
  onClose,
}: PeerExplorerModalProps) {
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
  const [preview, setPreview] = useState<{
    networkId: string;
    network: NetworkDagInput;
    dag: AgentDagSpec;
    diff: DagDiff;
  } | null>(null);
  const [liveStream, setLiveStream] = useState<{ agentId: string; text: string } | null>(null);

  const handleLoadManifest = async () => {
    setLoadingManifest(true);
    setError(null);
    setNotice(null);
    setRunResult(null);
    setManifest(null);
    setPreview(null);
    setLiveStream(null);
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

  const handlePreviewNetwork = async (networkId: string) => {
    setBusyNetworkId(networkId);
    setError(null);
    setNotice(null);
    setPreview(null);
    try {
      const { network } = await fetchPeerNetwork(manifestUrl, networkId);
      const dag = networkToDagSpec(network);
      if (dag.nodes.length === 0) {
        setError(`Network "${networkId}" has no usable agents to import.`);
        return;
      }
      setPreview({
        networkId,
        network,
        dag,
        diff: diffDagSpecs(currentDag, dag),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load network preview");
    } finally {
      setBusyNetworkId(null);
    }
  };

  const handleConfirmImport = () => {
    if (!preview) return;
    const imported = onImportNetwork(preview.network);
    if (!imported) {
      setError(`Network "${preview.networkId}" could not be imported (no usable agents).`);
      return;
    }
    onClose();
  };

  const handleRunNetwork = async (networkId: string) => {
    setBusyNetworkId(networkId);
    setError(null);
    setNotice(null);
    setRunResult(null);
    setLiveStream(null);
    let lastFlush = 0;
    try {
      const result = await runAgentNetwork(manifestUrl, prompt, byok, networkId, {
        onToken: (agentId, _delta, accumulated) => {
          const now = performance.now();
          if (now - lastFlush < 100) return;
          lastFlush = now;
          setLiveStream({ agentId, text: accumulated });
        },
      });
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
      setLiveStream(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="peer-explorer-title"
        className="w-full max-w-2xl max-h-[calc(100dvh-1rem)] sm:max-h-[90vh] overflow-y-auto rounded-sm border-2 border-zinc-500 bg-[#1A1A1E] p-3 sm:p-5 space-y-4 shadow-[6px_6px_0px_#09090b]"
      >
        <div className="flex items-start justify-between gap-2 border-b-2 border-zinc-700 pb-3">
          <div className="flex items-start gap-2 min-w-0">
            <Globe className="w-4 h-4 mt-0.5 shrink-0 text-fuchsia-400" />
            <div className="min-w-0">
              <h2 id="peer-explorer-title" className="text-sm font-bold text-zinc-100">
                Peer Agentic Site Explorer
              </h2>
              <p className="text-[11px] text-zinc-400">
                Discover a peer&apos;s <span className="font-mono">agent-manifest.json</span>, import
                its networks onto the canvas, or run them directly.
              </p>
            </div>
          </div>
          <Button variant="ghost" size="sm" className="shrink-0" onClick={onClose}>
            Close
          </Button>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-zinc-200" htmlFor="peer-manifest-url">
            Peer Manifest URL
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <Input
              id="peer-manifest-url"
              value={manifestUrl}
              onChange={(e) => setManifestUrl(e.target.value)}
              placeholder="https://peer-site.example/agent-manifest.json"
              className="font-mono text-[11px] min-w-0 flex-1"
            />
            <Button
              variant="purple"
              className="w-full sm:w-auto shrink-0"
              disabled={loadingManifest || !manifestUrl.trim()}
              onClick={handleLoadManifest}
            >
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

        {liveStream && (
          <div className="rounded-sm border-2 border-purple-600 bg-[#121215] p-2 space-y-1">
            <div className="text-[10px] font-mono text-purple-300">
              Streaming from agent &ldquo;{liveStream.agentId}&rdquo;...
            </div>
            <pre className="text-[11px] text-zinc-300 whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
              {liveStream.text}
            </pre>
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
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => handlePreviewNetwork(network.id)}
                    >
                      <Download className="w-3.5 h-3.5" />
                      Preview Import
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

        {preview && (
          <div className="rounded-sm border-2 border-cyan-700 bg-[#121215] p-3 space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-cyan-200">
                  Import Preview: {preview.dag.name}
                </div>
                <div className="text-[10px] font-mono text-zinc-500">
                  {preview.dag.nodes.length} nodes · {preview.dag.edges.length} edges vs current canvas
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => setPreview(null)}>
                  Cancel
                </Button>
                <Button variant="default" size="sm" onClick={handleConfirmImport}>
                  Confirm Import
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
              <span className="px-1.5 py-0.5 rounded-sm border border-lime-700 bg-lime-950/60 text-lime-300">
                +{preview.diff.summary.added} added
              </span>
              <span className="px-1.5 py-0.5 rounded-sm border border-amber-700 bg-amber-950/60 text-amber-300">
                ~{preview.diff.summary.changed} changed
              </span>
              <span className="px-1.5 py-0.5 rounded-sm border border-zinc-700 bg-zinc-900 text-zinc-400">
                -{preview.diff.summary.removed} removed
              </span>
              <span className="px-1.5 py-0.5 rounded-sm border border-slate-700 bg-slate-900 text-slate-300">
                ={preview.diff.summary.unchanged} unchanged
              </span>
              <span className="px-1.5 py-0.5 rounded-sm border border-cyan-700 bg-cyan-950/60 text-cyan-300">
                edges +{preview.diff.summary.edgesAdded} / -{preview.diff.summary.edgesRemoved}
              </span>
            </div>

            <div className="max-h-48 overflow-y-auto space-y-1">
              {preview.diff.nodes.map((node) => {
                const dagNode = preview.dag.nodes.find((n) => n.id === node.nodeId);
                const meta = dagNode
                  ? [
                      dagNode.data.kind === "gate"
                        ? dagNode.data.gateApproved === true
                          ? "gate:approved"
                          : "gate:blocked"
                        : "",
                      dagNode.data.kind === "loop"
                        ? `loop:max ${dagNode.data.maxIterations ?? 2}`
                        : "",
                      dagNode.data.retries
                        ? `retries:${dagNode.data.retries}`
                        : "",
                      dagNode.data.dataUrl ? `data:${dagNode.data.dataUrl}` : "",
                      dagNode.data.peerManifestUrl
                        ? `peer:${dagNode.data.peerManifestUrl}`
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" ")
                  : "";
                const badge =
                  node.verdict === "added"
                    ? { symbol: "+", cls: "text-lime-300" }
                    : node.verdict === "removed"
                      ? { symbol: "-", cls: "text-zinc-500" }
                      : node.verdict === "changed"
                        ? { symbol: "~", cls: "text-amber-300" }
                        : { symbol: "=", cls: "text-zinc-500" };
                return (
                  <div
                    key={node.nodeId}
                    className="rounded-sm border border-zinc-800 bg-[#18181b] px-2 py-1 text-[10px] font-mono space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        <span className={badge.cls}>{badge.symbol}</span> {node.label}{" "}
                        <span className="text-zinc-500">
                          ({node.kind ?? "causal_agent"})
                        </span>
                      </span>
                      {node.changedFields.length > 0 && (
                        <span className="text-amber-300 truncate shrink-0">
                          Δ {node.changedFields.join(", ")}
                        </span>
                      )}
                    </div>
                    {meta && (
                      <div className="text-[9px] text-fuchsia-300/90 truncate" title={meta}>
                        {meta}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="text-[10px] text-zinc-500">
              Importing replaces the current canvas with this network.
            </p>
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
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-mono">
                  <span className="text-fuchsia-300 break-all">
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
