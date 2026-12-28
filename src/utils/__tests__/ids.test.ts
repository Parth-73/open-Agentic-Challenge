import { describe, expect, it } from "vitest";
import { makeUniqueId } from "../ids";

describe("makeUniqueId", () => {
  it("returns a prefixed id not present in the existing set", () => {
    const id = makeUniqueId("causal_agent", ["a", "b"]);
    expect(id.startsWith("causal_agent_")).toBe(true);
    expect(["a", "b"]).not.toContain(id);
  });

  it("avoids collisions deterministically", () => {
    const first = makeUniqueId("node", []);
    const second = makeUniqueId("node", [first]);
    expect(second).not.toBe(first);
    expect(second.startsWith(first)).toBe(true);
  });
});
