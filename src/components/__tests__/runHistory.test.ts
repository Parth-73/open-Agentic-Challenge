import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadRunHistory, saveRunRecord } from "../AirflowRunGrid";

function createStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    removeItem: (key) => void store.delete(key),
    setItem: (key, value) => void store.set(key, value),
  };
}

describe("run history storage", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createStorage());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const record = (id: string) => ({
    runId: id,
    dagId: "dag",
    timestamp: "12:00:00",
    totalMs: 10,
    logs: [],
  });

  it("saves and loads newest-first records", () => {
    saveRunRecord(record("r1"));
    const history = saveRunRecord(record("r2"));
    expect(history.map((r) => r.runId)).toEqual(["r2", "r1"]);
    expect(loadRunHistory().map((r) => r.runId)).toEqual(["r2", "r1"]);
  });

  it("filters out invalid entries and tolerates malformed JSON", () => {
    localStorage.setItem("open_agentic_dag_run_history_v1", "{oops");
    expect(loadRunHistory()).toEqual([]);

    localStorage.setItem(
      "open_agentic_dag_run_history_v1",
      JSON.stringify([record("ok"), { runId: 5 }, null, { runId: "x", dagId: "d", logs: "no" }])
    );
    expect(loadRunHistory().map((r) => r.runId)).toEqual(["ok"]);
  });

  it("keeps in-memory history when localStorage write throws", () => {
    vi.stubGlobal("localStorage", {
      ...createStorage(),
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    });
    const history = saveRunRecord(record("r1"));
    expect(history.map((r) => r.runId)).toEqual(["r1"]);
  });
});
