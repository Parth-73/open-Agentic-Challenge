import { describe, expect, it } from "vitest";
import { dagHistoryReducer, MAX_UNDO_ENTRIES, type DagHistoryState } from "../dagHistory";
import type { AgentDagSpec } from "../../types/dag";

function makeDag(name: string): AgentDagSpec {
  return {
    id: "d",
    name,
    description: name,
    nodes: [{ id: "n", type: "trigger", position: { x: 0, y: 0 }, data: { label: name, kind: "trigger", status: "idle" } }],
    edges: [],
  };
}

describe("dagHistoryReducer", () => {
  it("commits edits and supports undo/redo", () => {
    const start: DagHistoryState = { present: makeDag("v1"), past: [], future: [] };
    const state1 = dagHistoryReducer(start, {
      type: "commit",
      updater: (prev) => ({ ...prev, name: "v2" }),
    });
    expect(state1.present.name).toBe("v2");
    expect(state1.past).toHaveLength(1);

    const undone = dagHistoryReducer(state1, { type: "undo" });
    expect(undone.present.name).toBe("v1");
    expect(undone.future).toHaveLength(1);

    const redone = dagHistoryReducer(undone, { type: "redo" });
    expect(redone.present.name).toBe("v2");
    expect(redone.future).toHaveLength(0);
  });

  it("updates without recording history and clears future on commit", () => {
    const start: DagHistoryState = { present: makeDag("v1"), past: [makeDag("v0")], future: [makeDag("v3")] };
    const updated = dagHistoryReducer(start, {
      type: "update",
      updater: (prev) => ({ ...prev, name: "v1b" }),
    });
    expect(updated.present.name).toBe("v1b");
    expect(updated.past).toHaveLength(1);
    expect(updated.future).toHaveLength(1);

    const committed = dagHistoryReducer(updated, {
      type: "commit",
      updater: (prev) => ({ ...prev, name: "v2" }),
    });
    expect(committed.future).toHaveLength(0);
    expect(committed.past.map((d) => d.name)).toEqual(["v0", "v1b"]);
  });

  it("replace resets history", () => {
    const start: DagHistoryState = { present: makeDag("v1"), past: [makeDag("v0")], future: [makeDag("v3")] };
    const replaced = dagHistoryReducer(start, { type: "replace", dag: makeDag("new") });
    expect(replaced).toEqual({ present: makeDag("new"), past: [], future: [] });
  });

  it("bounds undo history and no-ops on empty stacks", () => {
    let state: DagHistoryState = { present: makeDag("0"), past: [], future: [] };
    for (let i = 1; i <= MAX_UNDO_ENTRIES + 5; i++) {
      state = dagHistoryReducer(state, {
        type: "commit",
        updater: (prev) => ({ ...prev, name: String(i) }),
      });
    }
    expect(state.past).toHaveLength(MAX_UNDO_ENTRIES);

    const empty: DagHistoryState = { present: makeDag("x"), past: [], future: [] };
    expect(dagHistoryReducer(empty, { type: "undo" })).toBe(empty);
    expect(dagHistoryReducer(empty, { type: "redo" })).toBe(empty);
  });
});
