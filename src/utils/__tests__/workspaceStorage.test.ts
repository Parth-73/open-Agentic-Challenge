import { describe, expect, it } from "vitest";
import {
  LEGACY_WORKSPACE_STORAGE_KEY,
  WORKSPACE_STORAGE_KEY,
  loadWorkspace,
  parseWorkspaceSnapshot,
  saveWorkspace,
  serializeWorkspaceSnapshot,
  type LayoutDir,
} from "../workspaceStorage";
import { DAG_TEMPLATES } from "../../data/templates";

function createStorage(initial: Record<string, string> = {}): Storage {
  const store = new Map(Object.entries(initial));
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

describe("workspaceStorage", () => {
  it("round-trips a v2 snapshot with layoutDir and runInput", () => {
    const storage = createStorage();
    const dag = DAG_TEMPLATES[0];
    expect(saveWorkspace(storage, dag, "TB", "my goal")).toBe(true);
    const loaded = loadWorkspace(storage);
    expect(loaded.dag?.id).toBe(dag.id);
    expect(loaded.layoutDir).toBe("TB");
    expect(loaded.runInput).toBe("my goal");
    expect(loaded.migratedFromLegacy).toBe(false);
  });

  it("migrates legacy v1 raw DAG payloads", () => {
    const dag = DAG_TEMPLATES[1];
    const storage = createStorage({
      [LEGACY_WORKSPACE_STORAGE_KEY]: JSON.stringify(dag),
    });
    const loaded = loadWorkspace(storage);
    expect(loaded.migratedFromLegacy).toBe(true);
    expect(loaded.dag?.id).toBe(dag.id);
    expect(loaded.layoutDir).toBe("LR");
    expect(loaded.runInput).toBeNull();
  });

  it("sanitizes corrupted embedded DAGs and defaults bad layoutDir/runInput", () => {
    const raw = JSON.stringify({
      version: 2,
      dag: {
        id: "x",
        nodes: [
          { id: "a", type: "trigger", position: { x: "bad", y: 0 }, data: { label: "A", kind: "trigger" } },
          { id: "a", type: "trigger", position: { x: 0, y: 0 }, data: { label: "dup" } },
        ],
        edges: [{ id: "e", source: "a", target: "ghost" }],
      },
      layoutDir: "XX",
      runInput: 42,
    });
    const parsed = parseWorkspaceSnapshot(raw);
    expect(parsed).not.toBeNull();
    expect(parsed!.dag!.nodes).toHaveLength(1);
    expect(parsed!.dag!.edges).toHaveLength(0);
    expect(parsed!.layoutDir).toBe("LR");
    expect(parsed!.runInput).toBeNull();
  });

  it("returns defaults for malformed, unsupported, or unavailable storage", () => {
    expect(parseWorkspaceSnapshot("{oops")).toBeNull();
    expect(parseWorkspaceSnapshot(JSON.stringify({ version: 3, dag: DAG_TEMPLATES[0] }))).toBeNull();
    const loaded = loadWorkspace(createStorage({
      [WORKSPACE_STORAGE_KEY]: JSON.stringify({ version: 2, dag: { nodes: [] } }),
    }));
    expect(loaded.dag).toBeNull();
    expect(loaded.layoutDir).toBe("LR");
    expect(loadWorkspace(undefined).dag).toBeNull();
  });

  it("returns false when storage writes throw", () => {
    const storage = createStorage();
    storage.setItem = () => {
      throw new Error("quota");
    };
    expect(saveWorkspace(storage, DAG_TEMPLATES[0], "LR", "x")).toBe(false);
    expect(
      serializeWorkspaceSnapshot(DAG_TEMPLATES[0], "TB" as LayoutDir, "goal")
    ).toContain('"version":2');
  });
});

describe("workspace snapshot file round-trip", () => {
  it("serializes and parses an exportable snapshot preserving DAG order, layout, and run input", () => {
    const dag = DAG_TEMPLATES[1];
    const raw = serializeWorkspaceSnapshot(dag, "TB", "quarterly review");
    const parsed = parseWorkspaceSnapshot(raw);
    expect(parsed).not.toBeNull();
    expect(parsed!.dag?.id).toBe(dag.id);
    expect(parsed!.dag?.nodes.map((n) => n.id)).toEqual(dag.nodes.map((n) => n.id));
    expect(parsed!.layoutDir).toBe("TB");
    expect(parsed!.runInput).toBe("quarterly review");
    expect(parsed!.migratedFromLegacy).toBe(false);
  });
});
