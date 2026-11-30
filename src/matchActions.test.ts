import { describe, expect, it } from "vitest";
import {
  buildVanillaDoubleElimination,
  isOneLossFinal,
  isOneLossSemi,
  recordVanillaDrop,
  recordVanillaResult,
  restoreVanillaDrop,
  vanillaMatchActions,
  type VanillaMatch,
  type VanillaState,
} from "./doubleElimination.engine";
import { engineDisplayView } from "./stateView";
import { actionRefusal } from "./flowText";

// Tournament rules § 8 (#430): one lock rule for every action on a match.

const seedOrder = (n: number) => Array.from({ length: n }, (_, i) => i);
const box = (state: VanillaState, id: string): VanillaMatch => state.matches.find((match) => match.id === id)!;
const loserOf = (state: VanillaState, id: string): number => { const m = box(state, id); return m.slots[1 - m.winnerSide!] as number; };
/** Plays ready matches (side 0 wins), skipping `avoid`, until `done` holds. */
function playUntil(state: VanillaState, done: (s: VanillaState) => boolean, avoid: (m: VanillaMatch) => boolean = () => false): VanillaState {
  for (let guard = 0; guard < 60 && !done(state); guard++) {
    const next = state.matches.find((m) => m.status === "ready" && m.id !== "LL" && !avoid(m));
    if (!next) break;
    state = recordVanillaResult(state, next.id, 0);
  }
  expect(done(state)).toBe(true);
  return state;
}

describe("vanillaMatchActions (§ 8, #430)", () => {
  it("one path 1–3–5: 1 locked, 3 undo only, 5 open; 5's result locks 3", () => {
    let state = buildVanillaDoubleElimination(seedOrder(8));
    state = recordVanillaResult(state, "W1-1", 0);
    state = recordVanillaResult(state, "W1-2", 0);
    state = recordVanillaResult(state, "W2-1", 0);
    let actions = vanillaMatchActions(state);
    expect(actions["W1-1"]).toEqual({ kind: "locked", blockedBy: ["W2-1"] });
    expect(actions["W2-1"]).toEqual({ kind: "undo" });
    expect(actions["W3-1"]).toEqual({ kind: "open" });
    state = playUntil(state, (s) => box(s, "W3-1").status === "ready", (m) => m.id === "W3-1" || m.slots.includes(loserOf(state, "W2-1")));
    state = recordVanillaResult(state, "W3-1", 0);
    actions = vanillaMatchActions(state);
    expect(actions["W2-1"]).toEqual({ kind: "locked", blockedBy: ["W3-1"] });
    expect(actions["W3-1"]).toEqual({ kind: "undo" });
  });

  it("3 is locked by its other player's later result even while 5 is open", () => {
    let state = buildVanillaDoubleElimination(seedOrder(8));
    state = recordVanillaResult(state, "W1-1", 0);
    state = recordVanillaResult(state, "W1-2", 0);
    state = recordVanillaResult(state, "W2-1", 0);
    const other = loserOf(state, "W2-1");
    const next = (s: VanillaState) => s.matches.find((m) => m.bracket === "losers" && m.status !== "done" && m.slots.includes(other))!;
    state = playUntil(state, (s) => next(s).status === "ready", (m) => m.id === "W3-1" || m.slots.includes(other));
    const later = next(state).id;
    state = recordVanillaResult(state, later, 0);
    const actions = vanillaMatchActions(state);
    expect(box(state, "W3-1").status).not.toBe("done");
    expect(actions["W2-1"]).toEqual({ kind: "locked", blockedBy: [later] });
    expect(actions["W3-1"]).toEqual({ kind: "open" });
  });

  it("a Not played match counts as a result: it locks the matches its players came from, and is itself undo (restore) only", () => {
    let state = buildVanillaDoubleElimination(seedOrder(8));
    state = playUntil(state, (s) => box(s, "W3-1").status === "done");
    expect(box(state, "F").status).toBe("waiting");
    state = recordVanillaDrop(state, "F");
    const actions = vanillaMatchActions(state);
    expect(actions.F).toEqual({ kind: "undo" });
    expect(actions["W3-1"].kind).toBe("locked");
    if (actions["W3-1"].kind === "locked") expect(actions["W3-1"].blockedBy).toContain("F");
    // Restored, the winners final is free again.
    expect(vanillaMatchActions(restoreVanillaDrop(state, "F"))["W3-1"]).toEqual({ kind: "undo" });
  });

  it("a draw counts as a result, and a cascade-skipped match is locked behind the explicit skip (lab: no drop seqs)", () => {
    let state = buildVanillaDoubleElimination(seedOrder(8));
    const semi = (s: VanillaState) => s.matches.find((m) => isOneLossSemi(s, m))!;
    state = playUntil(state, (s) => semi(s).status === "ready", (m) => isOneLossSemi(state, m));
    const semiId = semi(state).id;
    const feeders = state.results.filter((r) => r.players.some((p) => semi(state).slots.includes(p))).map((r) => r.matchId);
    state = recordVanillaDrop(state, semiId, true);
    const actions = vanillaMatchActions(state);
    expect(actions[semiId]).toEqual({ kind: "undo" });
    // Each semi player's last result is locked by the draw.
    for (const id of feeders) {
      const action = actions[id];
      expect(action.kind, id).toBe("locked");
      if (action.kind === "locked") expect(action.blockedBy.some((b) => b === semiId || box(state, b).status === "skipped"), id).toBe(true);
    }
    const cascaded = state.matches.filter((m) => m.status === "skipped" && m.id !== semiId);
    expect(cascaded.length).toBeGreaterThan(0);
    for (const m of cascaded) expect(actions[m.id], m.id).toEqual({ kind: "locked", blockedBy: [semiId] });
  });

  it("the explicit Not-played one-loss final locks the players who sit in it", () => {
    let state = buildVanillaDoubleElimination(seedOrder(8));
    const oneLossFinal = state.matches.find(isOneLossFinal)!.id;
    state = playUntil(state, (s) => box(s, "W3-1").status === "done", (m) => m.id === oneLossFinal);
    state = recordVanillaDrop(state, oneLossFinal);
    const actions = vanillaMatchActions(state);
    expect(actions[oneLossFinal]).toEqual({ kind: "undo" });
    expect(actions["W3-1"].kind).toBe("locked");
  });

  it("the view carries the actions, and actionRefusal words them", () => {
    let state = buildVanillaDoubleElimination(seedOrder(8));
    state = recordVanillaResult(state, "W1-1", 0);
    state = recordVanillaResult(state, "W1-2", 0);
    state = recordVanillaResult(state, "W2-1", 0);
    const view = engineDisplayView(state, seedOrder(8).map((i) => `P${i + 1}`));
    expect(view.matchActions["W1-1"].kind).toBe("locked");
    expect(actionRefusal(view, "W1-1", "undo")).toMatch(/^Undo .+ first\.$/);
    expect(actionRefusal(view, "W2-1", "undo")).toBeNull();
    expect(actionRefusal(view, "W2-1", "open")).toBe("Undo it first.");
    expect(actionRefusal(view, "W3-1", "open")).toBeNull();
  });
});
