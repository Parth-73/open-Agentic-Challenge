import { describe, expect, it } from "vitest";
import {
  buildRunHistoryBundle,
  importRunHistoryInto,
  parseRunHistoryBundle,
} from "../runHistoryBundle";
import { mergeRunHistories, sanitizeRunRecord, type DagRunRecord } from "../runHistory";

const RUN: DagRunRecord = {
  runId: "r1",
  dagId: "dag-a",
  timestamp: "10:00:00",
  totalMs: 120,
  logs: [
    {
      nodeId: "a",
      label: "A",
      status: "success",
      durationMs: 50,
      output: "ok",
      attempts: 2,
      tokens: 100,
      promptTokens: 60,
      completionTokens: 40,
      costUsd: 0.001,
    },
  ],
};

describe("run history sanitization", () => {
  it("sanitizes logs and drops invalid records or fields", () => {
    expect(sanitizeRunRecord(null)).toBeNull();
    expect(sanitizeRunRecord({ runId: "", dagId: "d", logs: [] })).toBeNull();
    expect(sanitizeRunRecord({ runId: "r", dagId: "d", logs: "nope" })).toBeNull();
    const cleaned = sanitizeRunRecord({
      runId: "  r  ",
      dagId: " d ",
      timestamp: "",
      totalMs: -5,
      extra: "ignored",
      logs: [
        { nodeId: "a", status: "weird", durationMs: -1, attempts: 99, tokens: -5, costUsd: 0.5 },
        { nodeId: "", label: "no id" },
        null,
        { nodeId: "b", label: " B ", status: "failed", output: 42, promptTokens: 7 },
      ],
    });
    expect(cleaned).not.toBeNull();
    expect(cleaned!.runId).toBe("r");
    expect(cleaned!.dagId).toBe("d");
    expect(cleaned!.totalMs).toBe(0);
    expect(cleaned!.timestamp).toBeTruthy();
    expect(cleaned!.logs).toHaveLength(2);
    expect(cleaned!.logs[0]).toEqual({
      nodeId: "a",
      label: "a",
      status: "success",
      durationMs: 0,
      output: "",
      attempts: 10,
      costUsd: 0.5,
    });
    expect(cleaned!.logs[1]).toMatchObject({
      nodeId: "b",
      label: "B",
      status: "failed",
      output: "",
      promptTokens: 7,
    });
  });
});

describe("run history bundles", () => {
  it("builds a versioned bundle and round-trips it", () => {
    const bundle = buildRunHistoryBundle([RUN], new Date("2026-02-03T04:05:06.000Z"));
    expect(bundle).toMatchObject({
      version: 1,
      exportedAt: "2026-02-03T04:05:06.000Z",
      runs: [RUN],
    });
    const parsed = parseRunHistoryBundle(JSON.stringify(bundle));
    expect(parsed).toEqual({ ok: true, runs: [RUN], skipped: 0 });
  });

  it("accepts a bare array, skips invalid entries, and reports duplicates as skipped", () => {
    const parsed = parseRunHistoryBundle(
      JSON.stringify([
        RUN,
        { ...RUN },
        { runId: 5 },
        { runId: "r2", dagId: "dag-b", logs: [] },
      ])
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.runs.map((r) => r.runId)).toEqual(["r1", "r2"]);
      expect(parsed.skipped).toBe(2);
    }
  });

  it("rejects malformed JSON, unsupported versions, missing runs, and empty usable sets", () => {
    expect(parseRunHistoryBundle("{nope")).toEqual({ ok: false, error: "File is not valid JSON." });
    expect(parseRunHistoryBundle("42")).toMatchObject({ ok: false });
    expect(parseRunHistoryBundle(JSON.stringify({ version: 2, runs: [] }))).toMatchObject({
      ok: false,
    });
    expect(parseRunHistoryBundle(JSON.stringify({ version: 1 }))).toMatchObject({ ok: false });
    expect(parseRunHistoryBundle(JSON.stringify({ version: 1, runs: [{ bad: true }] }))).toMatchObject({
      ok: false,
      error: "No usable run records were found in the bundle.",
    });
  });

  it("rejects oversized bundles", () => {
    const runs = Array.from({ length: 201 }, (_, i) => ({ ...RUN, runId: `r${i}` }));
    expect(parseRunHistoryBundle(JSON.stringify({ version: 1, runs }))).toMatchObject({
      ok: false,
    });
  });

  it("merges into existing history newest-first order without duplicates and caps at 20", () => {
    const existing = Array.from({ length: 19 }, (_, i) => ({
      ...RUN,
      runId: `existing-${i}`,
    }));
    const merged = mergeRunHistories(existing, [RUN, { ...RUN, runId: "existing-0" }, { ...RUN, runId: "new-1" }]);
    expect(merged.added).toBe(2);
    expect(merged.runs).toHaveLength(20);
    expect(merged.runs[0].runId).toBe("r1");
    expect(merged.runs[1].runId).toBe("new-1");
    expect(merged.runs[2].runId).toBe("existing-0");
    expect(merged.runs[merged.runs.length - 1].runId).toBe("existing-17");
  });

  it("imports into existing history with added/skipped counts", () => {
    const result = importRunHistoryInto([RUN], JSON.stringify([RUN, { ...RUN, runId: "r2" }]));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.added).toBe(1);
      expect(result.skipped).toBe(1);
      expect(result.runs.map((r) => r.runId)).toEqual(["r2", "r1"]);
    }
  });
});
