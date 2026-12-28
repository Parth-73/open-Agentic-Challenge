import { describe, expect, it } from "vitest";
import { canConnectDag } from "../dagEdges";

describe("canConnectDag", () => {
  const edges = [{ source: "a", target: "b" }];

  it("allows new connections between distinct nodes", () => {
    expect(canConnectDag(edges, { source: "b", target: "c" })).toBe(true);
    expect(canConnectDag(edges, { source: "a", target: "c" })).toBe(true);
  });

  it("rejects self-loops, duplicates, and missing endpoints", () => {
    expect(canConnectDag(edges, { source: "a", target: "a" })).toBe(false);
    expect(canConnectDag(edges, { source: "a", target: "b" })).toBe(false);
    expect(canConnectDag(edges, { source: "", target: "b" })).toBe(false);
    expect(canConnectDag(edges, { source: "a", target: null })).toBe(false);
    expect(canConnectDag(edges, {})).toBe(false);
  });
});
