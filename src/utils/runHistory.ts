import type { NodeRunLog } from "../runtime/browserRunner";
import type { NodeRunStatus } from "../types/dag";

export interface DagRunRecord {
  runId: string;
  dagId: string;
  timestamp: string;
  totalMs: number;
  logs: NodeRunLog[];
}

export const RUN_HISTORY_STORAGE_KEY = "open_agentic_dag_run_history_v1";
export const MAX_RUN_HISTORY = 20;

const RUN_STATUSES: readonly NodeRunStatus[] = [
  "idle",
  "queued",
  "running",
  "success",
  "failed",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteNonNegative(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

/** Sanitizes a single node log from persisted or imported run history. */
export function sanitizeRunLog(raw: unknown): NodeRunLog | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.nodeId !== "string" || !raw.nodeId.trim()) return null;
  const status: NodeRunStatus =
    typeof raw.status === "string" && (RUN_STATUSES as readonly string[]).includes(raw.status)
      ? (raw.status as NodeRunStatus)
      : "success";
  const durationMs = finiteNonNegative(raw.durationMs) ?? 0;
  const output = typeof raw.output === "string" ? raw.output : "";
  const label =
    typeof raw.label === "string" && raw.label.trim() ? raw.label.trim() : raw.nodeId.trim();
  const log: NodeRunLog = {
    nodeId: raw.nodeId.trim(),
    label,
    status,
    durationMs,
    output,
  };
  const attempts = finiteNonNegative(raw.attempts);
  if (attempts !== undefined && attempts >= 1) {
    log.attempts = Math.min(10, Math.round(attempts));
  }
  for (const field of ["tokens", "promptTokens", "completionTokens", "costUsd"] as const) {
    const value = finiteNonNegative(raw[field]);
    if (value !== undefined) log[field] = value;
  }
  return log;
}

/** Sanitizes one run record from localStorage or an imported history bundle. */
export function sanitizeRunRecord(raw: unknown): DagRunRecord | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.runId !== "string" || !raw.runId.trim()) return null;
  if (typeof raw.dagId !== "string" || !raw.dagId.trim()) return null;
  if (!Array.isArray(raw.logs)) return null;
  const logs: NodeRunLog[] = [];
  for (const rawLog of raw.logs) {
    const log = sanitizeRunLog(rawLog);
    if (log) logs.push(log);
  }
  return {
    runId: raw.runId.trim(),
    dagId: raw.dagId.trim(),
    timestamp:
      typeof raw.timestamp === "string" && raw.timestamp.trim()
        ? raw.timestamp
        : new Date().toISOString(),
    totalMs: finiteNonNegative(raw.totalMs) ?? 0,
    logs,
  };
}

type ReadableStorage = Pick<Storage, "getItem">;
type WritableStorage = Pick<Storage, "setItem">;

export function loadRunHistory(storage?: ReadableStorage): DagRunRecord[] {
  try {
    const target =
      storage ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
    if (!target) return [];
    const raw = target.getItem(RUN_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const records: DagRunRecord[] = [];
    for (const entry of parsed) {
      const record = sanitizeRunRecord(entry);
      if (record) records.push(record);
    }
    return records.slice(0, MAX_RUN_HISTORY);
  } catch {
    return [];
  }
}

export function persistRunHistory(
  runs: readonly DagRunRecord[],
  storage?: WritableStorage
): void {
  try {
    const target =
      storage ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
    if (!target) return;
    target.setItem(
      RUN_HISTORY_STORAGE_KEY,
      JSON.stringify(runs.slice(0, MAX_RUN_HISTORY))
    );
  } catch {
    // Ignore storage quota / private-mode errors; keep in-memory history.
  }
}

export function saveRunRecord(record: DagRunRecord): DagRunRecord[] {
  const prev = loadRunHistory();
  const next = [record, ...prev].slice(0, MAX_RUN_HISTORY);
  persistRunHistory(next);
  return next;
}

function recordKey(record: DagRunRecord): string {
  return `${record.dagId}::${record.runId}`;
}

/**
 * Merges imported runs into existing history, placing newly imported runs at
 * the front (newest-first) and deduping by dagId + runId. When the combined
 * list exceeds `limit`, oldest existing entries are dropped so imported runs
 * are preserved.
 */
export function mergeRunHistories(
  existing: readonly DagRunRecord[],
  incoming: readonly DagRunRecord[],
  limit = MAX_RUN_HISTORY
): { runs: DagRunRecord[]; added: number } {
  const seen = new Set(existing.map(recordKey));
  const imported: DagRunRecord[] = [];
  for (const raw of incoming) {
    const record = sanitizeRunRecord(raw);
    if (!record) continue;
    const key = recordKey(record);
    if (seen.has(key)) continue;
    seen.add(key);
    imported.push(record);
  }
  return { runs: [...imported, ...existing].slice(0, limit), added: imported.length };
}
