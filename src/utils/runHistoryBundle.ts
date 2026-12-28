import {
  MAX_RUN_HISTORY,
  mergeRunHistories,
  sanitizeRunRecord,
  type DagRunRecord,
} from "./runHistory";

export const RUN_HISTORY_BUNDLE_VERSION = 1;
export const MAX_IMPORTED_RUNS = 200;

export interface RunHistoryBundle {
  version: 1;
  exportedAt: string;
  runs: DagRunRecord[];
}

export type ParseRunHistoryBundleResult =
  | { ok: true; runs: DagRunRecord[]; skipped: number }
  | { ok: false; error: string };

export function buildRunHistoryBundle(
  runs: readonly DagRunRecord[],
  now: Date = new Date()
): RunHistoryBundle {
  return {
    version: RUN_HISTORY_BUNDLE_VERSION,
    exportedAt: now.toISOString(),
    runs: runs.slice(0, MAX_RUN_HISTORY),
  };
}

/**
 * Parses and sanitizes an imported run-history bundle. Also accepts a bare
 * array of run records for convenience. Invalid entries are skipped; completely
 * malformed payloads return an error instead of throwing.
 */
export function parseRunHistoryBundle(jsonText: string): ParseRunHistoryBundleResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: "File is not valid JSON." };
  }

  let rawRuns: unknown;
  if (Array.isArray(parsed)) {
    rawRuns = parsed;
  } else if (typeof parsed === "object" && parsed !== null) {
    const record = parsed as Record<string, unknown>;
    if (record.version !== undefined && record.version !== RUN_HISTORY_BUNDLE_VERSION) {
      return {
        ok: false,
        error: `Unsupported run history bundle version: ${String(record.version)}.`,
      };
    }
    rawRuns = record.runs;
  } else {
    return { ok: false, error: "Run history bundle must be a JSON object." };
  }

  if (!Array.isArray(rawRuns)) {
    return { ok: false, error: "Run history bundle is missing a runs array." };
  }
  if (rawRuns.length > MAX_IMPORTED_RUNS) {
    return {
      ok: false,
      error: `Run history bundle is too large (${rawRuns.length} runs; max ${MAX_IMPORTED_RUNS}).`,
    };
  }

  const runs: DagRunRecord[] = [];
  let skipped = 0;
  const seen = new Set<string>();
  for (const raw of rawRuns) {
    const run = sanitizeRunRecord(raw);
    if (!run) {
      skipped += 1;
      continue;
    }
    const key = `${run.dagId}::${run.runId}`;
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    runs.push(run);
  }

  if (runs.length === 0) {
    return { ok: false, error: "No usable run records were found in the bundle." };
  }
  return { ok: true, runs, skipped };
}

export function importRunHistoryInto(
  existing: readonly DagRunRecord[],
  jsonText: string
):
  | { ok: true; runs: DagRunRecord[]; added: number; skipped: number }
  | { ok: false; error: string } {
  const parsed = parseRunHistoryBundle(jsonText);
  if (!parsed.ok) return parsed;
  const merged = mergeRunHistories(existing, parsed.runs);
  return {
    ok: true,
    runs: merged.runs,
    added: merged.added,
    skipped: parsed.skipped + (parsed.runs.length - merged.added),
  };
}
