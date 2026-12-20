import { describe, expect, it } from "vitest";
import { applyVote, toggleVote } from "./interactions";

describe("reações", () => {
  it("clicar no mesmo ícone tira a reação; no outro, troca", () => {
    expect(toggleVote(0, 1)).toBe(1);
    expect(toggleVote(1, 1)).toBe(0);
    expect(toggleVote(1, -1)).toBe(-1);
    expect(toggleVote(-1, -1)).toBe(0);
  });

  it("ajusta as contagens ao trocar de reação", () => {
    const c = { up: 3, down: 2 };
    expect(applyVote(c, 0, 1)).toEqual({ up: 4, down: 2 });
    expect(applyVote(c, 1, 0)).toEqual({ up: 2, down: 2 });
    expect(applyVote(c, 1, -1)).toEqual({ up: 2, down: 3 });
    expect(applyVote(c, -1, 1)).toEqual({ up: 4, down: 1 });
    expect(applyVote({ up: 0, down: 0 }, 1, 0)).toEqual({ up: 0, down: 0 });
  });
});
