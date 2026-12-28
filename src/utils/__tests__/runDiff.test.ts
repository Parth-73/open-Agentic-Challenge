import { describe, expect, it } from "vitest";
import { diffRuns } from "../runDiff";
import type { NodeRunLog } from "../../runtime/browserRunner";

function log(partial: Partial<NodeRunLog> & { nodeId: string }): NodeRunLog {
  return {
    label: partial.nodeId,
    status: "success",
    durationMs: 100,
    output: "out",
    ...partial,
  };
}

describe("diffRuns", () => {
  it("classifies added, removed, improved, regressed, changed, and same nodes", () => {
    const baseline = {
      logs: [
        log({ nodeId: "same", output: "same" }),
        log({ nodeId: "improved", status: "failed", output: "boom", durationMs: 50 }),
        log({ nodeId: "regressed", status: "success", output: "ok", tokens: 10, costUsd: 0.001 }),
        log({ nodeId: "changed", output: "old", tokens: 20, costUsd: 0.002 }),
        log({ nodeId: "removed", durationMs: 30 }),
      ],
    };
    const current = {
      logs: [
        log({ nodeId: "same", output: "same", durationMs: 90 }),
        log({ nodeId: "improved", status: "success", output: "fixed", durationMs: 80, tokens: 5 }),
        log({ nodeId: "regressed", status: "failed", output: "err", tokens: 4, costUsd: 0.0005 }),
        log({ nodeId: "changed", output: "new", tokens: 35, costUsd: 0.004 }),
        log({ nodeId: "added", label: "Added", durationMs: 200, tokens: 7, costUsd: 0.003 }),
      ],
    };

    const diff = diffRuns(baseline, current);
    const byId = new Map(diff.nodes.map((n) => [n.nodeId, n]));
    expect(byId.get("same")!.verdict).toBe("same");
    expect(byId.get("same")!.outputChanged).toBe(false);
    expect(byId.get("same")!.durationDeltaMs).toBe(-10);
    expect(byId.get("improved")!.verdict).toBe("improved");
    expect(byId.get("improved")!.statusChange).toEqual({ from: "failed", to: "success" });
    expect(byId.get("improved")!.durationDeltaMs).toBe(30);
    expect(byId.get("regressed")!.verdict).toBe("regressed");
    expect(byId.get("regressed")!.statusChange).toEqual({ from: "success", to: "failed" });
    expect(byId.get("regressed")!.tokensDelta).toBe(-6);
    expect(byId.get("changed")!.verdict).toBe("changed");
    expect(byId.get("changed")!.outputChanged).toBe(true);
    expect(byId.get("changed")!.tokensDelta).toBe(15);
    expect(byId.get("removed")!.verdict).toBe("removed");
    expect(byId.get("removed")!.durationDeltaMs).toBe(-30);
    expect(byId.get("added")!.verdict).toBe("added");
    expect(byId.get("added")!.label).toBe("Added");

    expect(diff.nodes.map((n) => n.nodeId)).toEqual([
      "same",
      "improved",
      "regressed",
      "changed",
      "removed",
      "added",
    ]);
    expect(diff.summary).toMatchObject({
      same: 1,
      improved: 1,
      regressed: 1,
      changed: 1,
      removed: 1,
      added: 1,
    });
    expect(diff.summary.durationDeltaMs).toBe(-10 + 30 + 0 + 0 - 30 + 200);
    expect(diff.summary.tokensDelta).toBe(0 + 5 - 6 + 15 + 7);
    expect(diff.summary.costDeltaUsd).toBeCloseTo(0.0005 - 0.001 + 0.002 + 0.003, 12);
  });

  it("omits cost deltas when no run has cost data", () => {
    const diff = diffRuns(
      { logs: [log({ nodeId: "a", tokens: 5 })] },
      { logs: [log({ nodeId: "a", tokens: 8 })] }
    );
    expect(diff.summary.costDeltaUsd).toBeUndefined();
    expect(diff.nodes[0].costDeltaUsd).toBeUndefined();
    expect(diff.summary.tokensDelta).toBe(3);
  });

  it("handles empty runs", () => {
    const diff = diffRuns({ logs: [] }, { logs: [] });
    expect(diff.nodes).toEqual([]);
    expect(diff.summary.durationDeltaMs).toBe(0);
    expect(diff.summary.tokensDelta).toBe(0);
  });
});
