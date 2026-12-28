import {
  normalizeManifest,
  normalizeNetwork,
  type AgentManifest,
  type AgentNetwork,
} from "./networkRuntime";
import { DEFAULT_FETCH_TIMEOUT_MS, fetchWithTimeout } from "./fetchTimeout";

export interface PeerDiscoveryOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  signal?: AbortSignal;
}

function defaultBase(): string {
  if (typeof location !== "undefined" && location.href) return location.href;
  return "http://localhost/";
}

/**
 * Resolves a manifest/network URL. Only http(s) URLs and root-relative paths
 * are allowed (rejects javascript:, file:, protocol-relative //host URLs).
 */
export function resolvePeerUrl(input: string, base: string = defaultBase()): string {
  const trimmed = input.trim();
  if (!trimmed) throw new Error("URL is required");
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    const resolved = new URL(trimmed, base).toString();
    if (resolved.startsWith("http://") || resolved.startsWith("https://")) return resolved;
  }
  throw new Error(`Unsupported URL "${input}": use http(s) or a root-relative path`);
}

export async function fetchPeerManifest(
  manifestUrl: string,
  options: PeerDiscoveryOptions = {}
): Promise<AgentManifest> {
  const resolved = resolvePeerUrl(manifestUrl);
  const res = await fetchWithTimeout(
    options.fetchImpl ?? fetch,
    resolved,
    { headers: { accept: "application/json" } },
    options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS,
    options.signal
  );
  if (!res.ok) {
    throw new Error(`Failed to load peer manifest (HTTP ${res.status}) from ${resolved}`);
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error(`Peer manifest at ${resolved} is not valid JSON`);
  }
  return normalizeManifest(data);
}

export interface FetchedPeerNetwork {
  manifest: AgentManifest;
  networkMeta: NonNullable<AgentManifest["networks"]>[number];
  network: AgentNetwork;
}

export async function fetchPeerNetwork(
  manifestUrl: string,
  networkId: string,
  options: PeerDiscoveryOptions = {}
): Promise<FetchedPeerNetwork> {
  const resolvedManifest = resolvePeerUrl(manifestUrl);
  const manifest = await fetchPeerManifest(resolvedManifest, options);
  const networkMeta = (manifest.networks ?? []).find((n) => n.id === networkId);
  if (!networkMeta) {
    throw new Error(`Network "${networkId}" was not found in ${resolvedManifest}`);
  }

  const networkUrl = resolvePeerUrl(networkMeta.network_file, resolvedManifest);
  const res = await fetchWithTimeout(
    options.fetchImpl ?? fetch,
    networkUrl,
    { headers: { accept: "application/json" } },
    options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS,
    options.signal
  );
  if (!res.ok) {
    throw new Error(`Failed to load network file (HTTP ${res.status}) from ${networkUrl}`);
  }
  let raw: unknown;
  try {
    raw = await res.json();
  } catch {
    throw new Error(`Network file at ${networkUrl} is not valid JSON`);
  }
  return {
    manifest,
    networkMeta,
    network: normalizeNetwork(raw),
  };
}
