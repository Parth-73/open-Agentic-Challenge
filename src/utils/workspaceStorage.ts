import type { AgentDagSpec } from "../types/dag";
import { sanitizeDagSpec } from "../compiler/parseDag";

export const WORKSPACE_STORAGE_KEY = "open_agentic_dag_workspace_v2";
export const LEGACY_WORKSPACE_STORAGE_KEY = "open_agentic_dag_workspace_v1";

export type LayoutDir = "LR" | "TB";

export interface WorkspaceSnapshot {
  version: 2;
  dag: AgentDagSpec;
  layoutDir: LayoutDir;
  runInput: string;
  updatedAt: string;
}

export interface LoadedWorkspace {
  dag: AgentDagSpec | null;
  layoutDir: LayoutDir;
  runInput: string | null;
  migratedFromLegacy: boolean;
}

type ReadableStorage = Pick<Storage, "getItem">;
type WritableStorage = Pick<Storage, "setItem">;

function defaultLoaded(): LoadedWorkspace {
  return { dag: null, layoutDir: "LR", runInput: null, migratedFromLegacy: false };
}

function isLayoutDir(value: unknown): value is LayoutDir {
  return value === "LR" || value === "TB";
}

/**
 * Parses a v2 workspace snapshot. Returns null when the payload is malformed
 * or the embedded DAG has no usable nodes.
 */
export function parseWorkspaceSnapshot(raw: string | null): LoadedWorkspace | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    if (record.version !== 2) return null;
    const dag = sanitizeDagSpec(record.dag);
    if (!dag) return null;
    return {
      dag,
      layoutDir: isLayoutDir(record.layoutDir) ? record.layoutDir : "LR",
      runInput: typeof record.runInput === "string" ? record.runInput : null,
      migratedFromLegacy: false,
    };
  } catch {
    return null;
  }
}

/**
 * Loads the v2 workspace, falling back to migrating the legacy v1 raw DAG
 * payload, and finally returning empty defaults.
 */
export function loadWorkspace(storage: ReadableStorage | undefined): LoadedWorkspace {
  if (!storage) return defaultLoaded();
  try {
    const v2 = parseWorkspaceSnapshot(storage.getItem(WORKSPACE_STORAGE_KEY));
    if (v2 && v2.dag) return v2;
  } catch {
    // Storage unavailable or blocked
  }
  try {
    const legacyRaw = storage.getItem(LEGACY_WORKSPACE_STORAGE_KEY);
    if (legacyRaw) {
      const dag = sanitizeDagSpec(JSON.parse(legacyRaw));
      if (dag) {
        return { dag, layoutDir: "LR", runInput: null, migratedFromLegacy: true };
      }
    }
  } catch {
    // Ignore malformed legacy payloads
  }
  return defaultLoaded();
}

export function serializeWorkspaceSnapshot(
  dag: AgentDagSpec,
  layoutDir: LayoutDir,
  runInput: string
): string {
  const snapshot: WorkspaceSnapshot = {
    version: 2,
    dag,
    layoutDir,
    runInput,
    updatedAt: new Date().toISOString(),
  };
  return JSON.stringify(snapshot);
}

export function saveWorkspace(
  storage: WritableStorage | undefined,
  dag: AgentDagSpec,
  layoutDir: LayoutDir,
  runInput: string
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(WORKSPACE_STORAGE_KEY, serializeWorkspaceSnapshot(dag, layoutDir, runInput));
    return true;
  } catch {
    return false;
  }
}
