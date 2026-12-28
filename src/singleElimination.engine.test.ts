import { describe, expect, it } from "vitest";
import {
  buildSingleElimination,
  clearSingleEliminationResult,
  parseSingleEliminationMoves,
  parseSingleEliminationResults,
  recordSingleEliminationMove,
  recordSingleEliminationResult,
  recordSingleEliminationWalkover,
  replaySingleElimination,
  singleEliminationChampion,
  singleEliminationMatchActions,
  singleEliminationMovableSpots,
  singleEliminationMoveAllowed,
  singleEliminationMoveTargets,
  singleEliminationStandings,
  type SingleEliminationState,
} from "./singleElimination.engine";

// Rules § 10.

const players = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const matchOf = (state: SingleEliminationState, id: string) => state.matches.find((m) => m.id === id)!;
const ready = (state: SingleEliminationState) => state.matches.filter((m) => m.status === "ready");

/** Play every match, side 0 or side 1 by a simple deterministic pattern. */
function playOut(state: SingleEliminationState, pick: (i: number) => 0 | 1 = () => 0): SingleEliminationState {
  let next = state;
  for (let i = 0; ready(next).length; i++) next = recordSingleEliminationResult(next, ready(next)[0].id, pick(i));
  return next;
}

describe("single elimination: the bracket", () => {
  it.each([2, 3, 4, 5, 6, 7, 8, 9, 13, 16, 17, 31, 32])("%i players: one match fewer than players, byes to the top seeds, no empty seat from a bye", (n) => {
    const state = buildSingleElimination(players(n));
    let size = 2; while (size < n) size *= 2;
    expect(state.matches).toHaveLength(n - 1);
    expect(state.rounds).toBe(Math.log2(size));
    const byePlayers = state.matches.flatMap((m) => ([0, 1] as const).filter((side) => m.bye[side]).map((side) => m.slots[side]));
    expect(byePlayers.sort((a, b) => a! - b!)).toEqual(players(size - n));
    for (const match of state.matches.filter((m) => m.round === 1)) expect(match.status).toBe("ready");
    // Everyone is placed exactly once.
    const placed = state.matches.flatMap((m) => m.slots).filter((slot) => slot !== null);
    expect(new Set(placed).size).toBe(placed.length);
    expect(placed).toHaveLength(n);
  });

  it("6 players: seeds 1 and 2 have byes and wait in round two, 3–6 play round one", () => {
    // Player index = seed - 1 here.
    const state = buildSingleElimination(players(6));
    expect(state.matches.filter((m) => m.round === 1).map((m) => m.slots.sort())).toEqual([[3, 4], [2, 5]]);
    const semis = state.matches.filter((m) => m.round === 2);
    expect(semis.map((m) => ({ id: m.id, slots: m.slots, bye: m.bye }))).toEqual([
      { id: "R2-1", slots: [0, null], bye: [true, false] },
      { id: "R2-2", slots: [1, null], bye: [true, false] },
    ]);
    expect(matchOf(state, "R3-1").winnerTo).toBeNull();
  });

  it("refuses fewer than two players or repeated players", () => {
    expect(() => buildSingleElimination([0])).toThrow();
    expect(() => buildSingleElimination([0, 0, 1])).toThrow();
  });
});

describe("single elimination: results, places and the champion", () => {
  it("the winner goes on, the loser is out with a place; the final makes the champion", () => {
    let state = buildSingleElimination(players(8));
    state = recordSingleEliminationResult(state, "R1-1", 1, [3, 7]);
    const r11 = matchOf(state, "R1-1");
    expect(matchOf(state, "R2-1").slots[0]).toBe(r11.slots[1]);
    expect(singleEliminationStandings(state)).toEqual([{ place: 5, player: r11.slots[0] }]);
    state = playOut(state);
    expect(singleEliminationChampion(state)).not.toBeNull();
    const places = singleEliminationStandings(state).map((s) => s.place);
    expect(places).toEqual([1, 2, 3, 3, 5, 5, 5, 5]);
  });

  it.each([2, 3, 5, 6, 11, 16, 25, 32])("%i players played out: every player placed once, places 1, 2, joint 3rd, joint 5th…", (n) => {
    const state = playOut(buildSingleElimination(players(n)), (i) => (i % 3 === 0 ? 1 : 0));
    const standings = singleEliminationStandings(state);
    expect(standings.map((s) => s.player).sort((a, b) => a - b)).toEqual(players(n));
    expect(standings.filter((s) => s.place === 1)).toHaveLength(1);
    if (n >= 2) expect(standings.filter((s) => s.place === 2)).toHaveLength(1);
    if (n >= 3) expect(standings.filter((s) => s.place === 3).length).toBeLessThanOrEqual(2);
    for (const { place } of standings) expect([1, 2, 3, 5, 9, 17]).toContain(place);
  });

  it("only a ready match takes a result; a finished one says undo first (§ 8: no change winner)", () => {
    let state = buildSingleElimination(players(8));
    expect(() => recordSingleEliminationResult(state, "R2-1", 0)).toThrow("not playable");
    state = recordSingleEliminationResult(state, "R1-1", 0);
    expect(() => recordSingleEliminationResult(state, "R1-1", 1)).toThrow("Undo it first");
  });
});

describe("single elimination: undo and locked matches (§ 4, § 8)", () => {
  it("a result locks once its winner has a later result; undo backwards, one match at a time", () => {
    let state = buildSingleElimination(players(4));
    state = recordSingleEliminationResult(state, "R1-1", 0);
    expect(singleEliminationMatchActions(state)).toMatchObject({ "R1-1": { kind: "undo" }, "R1-2": { kind: "open" }, "R2-1": { kind: "open" } });
    state = recordSingleEliminationResult(state, "R1-2", 0);
    state = recordSingleEliminationResult(state, "R2-1", 0);
    expect(singleEliminationMatchActions(state)).toMatchObject({ "R1-1": { kind: "locked", blockedBy: ["R2-1"] }, "R2-1": { kind: "undo" } });
    expect(() => clearSingleEliminationResult(state, "R1-1")).toThrow("Undo R2-1 first.");
    state = clearSingleEliminationResult(state, "R2-1");
    state = clearSingleEliminationResult(state, "R1-1");
    expect(matchOf(state, "R1-1").status).toBe("ready");
    expect(matchOf(state, "R2-1").slots[0]).toBeNull();
    expect(() => clearSingleEliminationResult(state, "R1-1")).toThrow("no result");
  });
});

describe("single elimination: walkover (§ 9)", () => {
  it("routes like a result, no score, marked, and undoes like one", () => {
    const played = recordSingleEliminationResult(buildSingleElimination(players(8)), "R1-2", 1);
    let walked = recordSingleEliminationWalkover(buildSingleElimination(players(8)), "R1-2", 1);
    expect(walked.matches).toEqual(played.matches);
    expect(walked.results[0]).toMatchObject({ matchId: "R1-2", winnerSide: 1, walkover: true });
    expect(walked.results[0].scores).toBeUndefined();
    walked = clearSingleEliminationResult(walked, "R1-2");
    expect(walked.results).toHaveLength(0);
  });
});

describe("single elimination: moves (§ 10: swap anyone with no result yet, byes included)", () => {
  it("6 players: every drawn player can be picked, including both bye players; targets skip their own match", () => {
    const state = buildSingleElimination(players(6));
    const spots = singleEliminationMovableSpots(state);
    expect(spots).toHaveLength(6);
    expect(spots).toContainEqual({ matchId: "R2-1", side: 0 });
    // Round one is R1-2 and R1-4 (the R1-1 and R1-3 pairs are the byes).
    const targets = singleEliminationMoveTargets(state, { matchId: "R1-2", side: 0 });
    expect(targets).toHaveLength(4);
    expect(targets.some((t) => t.matchId === "R1-2")).toBe(false);
    // The empty round-two seat waits for a winner: never a spot or a target.
    expect(spots).not.toContainEqual({ matchId: "R2-1", side: 1 });
  });

  it("swapping a bye player into round one: the bye stays with the seat", () => {
    let state = buildSingleElimination(players(6));
    const roundOnePlayer = matchOf(state, "R1-2").slots[0]!;
    state = recordSingleEliminationMove(state, { matchId: "R2-1", side: 0 }, { matchId: "R1-2", side: 0 });
    expect(matchOf(state, "R2-1")).toMatchObject({ slots: [roundOnePlayer, null], bye: [true, false] });
    expect(matchOf(state, "R1-2").slots[0]).toBe(0);
  });

  it("refused once either match has a result, or inside one match", () => {
    let state = buildSingleElimination(players(8));
    expect(singleEliminationMoveAllowed(state, { matchId: "R1-1", side: 0 }, { matchId: "R1-1", side: 1 })).toBe(false);
    state = recordSingleEliminationResult(state, "R1-1", 0);
    expect(singleEliminationMoveAllowed(state, { matchId: "R1-1", side: 0 }, { matchId: "R1-2", side: 0 })).toBe(false);
    expect(() => recordSingleEliminationMove(state, { matchId: "R1-1", side: 0 }, { matchId: "R1-2", side: 0 })).toThrow();
    // The winner now sitting in round two isn't a draw seat.
    expect(singleEliminationMoveTargets(state, { matchId: "R2-1", side: 0 })).toEqual([]);
    expect(singleEliminationMoveAllowed(state, { matchId: "R1-3", side: 0 }, { matchId: "R1-4", side: 1 })).toBe(true);
  });

  it("a bye player can't be swapped once their round-two match has a result", () => {
    let state = buildSingleElimination(players(5)); // seeds 1–3 have byes; R2-2 is two bye players, ready at once
    expect(matchOf(state, "R2-2").status).toBe("ready");
    state = recordSingleEliminationResult(state, "R2-2", 0);
    expect(singleEliminationMovableSpots(state).some((s) => s.matchId === "R2-2")).toBe(false);
  });
});

describe("single elimination: replay and stored JSON", () => {
  it("replays the same from stored results and moves; a move the rules refuse is left out", () => {
    let state = buildSingleElimination(players(7));
    state = recordSingleEliminationMove(state, { matchId: "R2-1", side: 0 }, { matchId: "R1-2", side: 1 });
    state = recordSingleEliminationResult(state, "R1-2", 0, [7, 5]);
    state = recordSingleEliminationWalkover(state, "R1-3", 1);
    state = recordSingleEliminationResult(state, "R2-1", 1);
    const stored = JSON.parse(JSON.stringify({ results: state.results, moves: state.moves }));
    const refused = { matchAId: "R1-2", sideA: 0, matchBId: "R1-4", sideB: 0, seq: 99 };
    const replayed = replaySingleElimination(state.seedOrder, parseSingleEliminationResults(stored.results), parseSingleEliminationMoves([...stored.moves, refused]));
    expect(replayed).toEqual(state);
  });

  it("refuses bad stored data", () => {
    expect(() => parseSingleEliminationResults([{ matchId: "R1-1", players: [0, 1], winnerSide: 2, seq: 1 }])).toThrow();
    expect(() => parseSingleEliminationResults([{ matchId: "R1-1", players: [0, 1], winnerSide: 0, seq: 1, walkover: false }])).toThrow();
    expect(() => parseSingleEliminationMoves([{ matchAId: "R1-1", sideA: 0, matchBId: "R1-2", seq: 1 }])).toThrow();
    expect(parseSingleEliminationResults(null)).toEqual([]);
  });
});

describe("single elimination stays separate", () => {
  it("imports nothing but the shared seeding helper", async () => {
    // The package has no Node types; tests run from the repo root.
    const fs = (await import("node:fs" as string)) as { readFileSync(path: string, encoding: "utf8"): string };
    const source = fs.readFileSync("src/singleElimination.engine.ts", "utf8");
    expect([...source.matchAll(/from "([^"]+)"/g)].map((m) => m[1])).toEqual(["./seeding"]);
  });
});
