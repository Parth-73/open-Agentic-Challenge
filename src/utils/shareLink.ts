import type { AgentDagSpec } from "../types/dag";
import { sanitizeDagSpec } from "../compiler/parseDag";
import type { LayoutDir } from "./workspaceStorage";

export const SHARE_HASH_PREFIX = "ws=";
/** Hard cap on encoded payload characters to keep shared URLs manageable. */
export const MAX_SHARE_PAYLOAD_CHARS = 200_000;

export interface WorkspaceShareState {
  dag: AgentDagSpec;
  layoutDir: LayoutDir;
  runInput: string;
}

interface SharePayloadV1 {
  v: 1;
  dag: AgentDagSpec;
  layoutDir: LayoutDir;
  runInput: string;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(payload: string): Uint8Array | null {
  if (!payload || !/^[A-Za-z0-9_-]+$/.test(payload)) return null;
  const padded = payload
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(payload.length / 4) * 4, "=");
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export function encodeWorkspaceShare(state: WorkspaceShareState): string {
  const payload: SharePayloadV1 = {
    v: 1,
    dag: state.dag,
    layoutDir: state.layoutDir === "TB" ? "TB" : "LR",
    runInput: state.runInput,
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const encoded = bytesToBase64Url(bytes);
  if (encoded.length > MAX_SHARE_PAYLOAD_CHARS) {
    throw new Error("Workspace is too large to share as a URL.");
  }
  return encoded;
}

/**
 * Decodes a shared workspace from a `#ws=<payload>` hash, a raw `ws=<payload>`
 * string, or a bare base64url payload. Returns null for malformed or oversized
 * payloads and sanitizes the embedded DAG.
 */
export function decodeWorkspaceShare(input: string | null | undefined): WorkspaceShareState | null {
  if (!input) return null;
  let raw = input.trim();
  if (raw.startsWith("#")) raw = raw.slice(1);
  if (raw.startsWith(SHARE_HASH_PREFIX)) raw = raw.slice(SHARE_HASH_PREFIX.length);
  if (!raw || raw.length > MAX_SHARE_PAYLOAD_CHARS) return null;

  const bytes = base64UrlToBytes(raw);
  if (!bytes) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    if (record.v !== 1) return null;
    const dag = sanitizeDagSpec(record.dag);
    if (!dag) return null;
    return {
      dag,
      layoutDir: record.layoutDir === "TB" ? "TB" : "LR",
      runInput: typeof record.runInput === "string" ? record.runInput : "",
    };
  } catch {
    return null;
  }
}

export function buildShareUrl(baseUrl: string, state: WorkspaceShareState): string {
  const url = new URL(baseUrl);
  url.hash = `${SHARE_HASH_PREFIX}${encodeWorkspaceShare(state)}`;
  return url.toString();
}

/** Extracts and decodes a shared workspace from a location hash, if present. */
export function decodeShareFromHash(hash: string | null | undefined): WorkspaceShareState | null {
  if (!hash || !hash.startsWith(`#${SHARE_HASH_PREFIX}`)) return null;
  return decodeWorkspaceShare(hash);
}
