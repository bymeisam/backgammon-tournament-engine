import { describe, expect, it } from "vitest";
import {
  buildDoubleElimination,
  clearDoubleEliminationResult,
  doubleEliminationEntryArrow,
  isOneLossFinal,
  isOneLossSemi,
  recordDoubleEliminationMove,
  recordDoubleEliminationMoves,
  recordDoubleEliminationLuckyLoserResult,
  recordDoubleEliminationResult,
  parseDoubleEliminationResults,
  replayDoubleElimination,
  doubleEliminationMoveAllowed,
  doubleEliminationStandings,
  type DoubleEliminationMatch,
  type DoubleEliminationSide,
  type DoubleEliminationSource,
  type DoubleEliminationState,
} from "./doubleElimination.engine";
import { tournamentChart } from "./chart";
import { canMakeDoubleEliminationMove, doubleEliminationMovableSpots, doubleEliminationMoveTargets } from "./moveRules";

const seedOrder = (n: number) => Array.from({ length: n }, (_, i) => i);
const round1 = (n: number) => {
  const state = buildDoubleElimination(seedOrder(n));
  return state.matches.filter((match) => match.id.startsWith("W1-")).map((match) => match.slots.map((p) => typeof p === "number" ? p + 1 : null));
};

// Independent fixtures generated once with brackets-manager 1.11.1, double elimination,
// grandFinal: "double"; irregular fields were padded with null seeds to the next power of two.
// Values are literal so changes to this engine cannot silently update their own expectations.
const bracketFixtures = [
  { n: 4, round1: [[1, 4], [2, 3]], drops: [ [["L1-1", 0], ["L1-1", 1]], [["L2-1", 1]] ] },
  { n: 5, round1: [[1, null], [4, 5], [2, null], [3, null]], drops: [ [["L1-1", 0], ["L1-1", 1], ["L1-2", 0], ["L1-2", 1]], [["L2-2", 1], ["L2-1", 1]], [["L4-1", 1]] ] },
  { n: 6, round1: [[1, null], [4, 5], [2, null], [3, 6]], drops: [ [["L1-1", 0], ["L1-1", 1], ["L1-2", 0], ["L1-2", 1]], [["L2-2", 1], ["L2-1", 1]], [["L4-1", 1]] ] },
  { n: 8, round1: [[1, 8], [4, 5], [2, 7], [3, 6]], drops: [ [["L1-1", 0], ["L1-1", 1], ["L1-2", 0], ["L1-2", 1]], [["L2-2", 1], ["L2-1", 1]], [["L4-1", 1]] ] },
  { n: 11, round1: [[1, null], [8, 9], [4, null], [5, null], [2, null], [7, 10], [3, null], [6, 11]], drops: [ [["L1-1", 0], ["L1-1", 1], ["L1-2", 0], ["L1-2", 1], ["L1-3", 0], ["L1-3", 1], ["L1-4", 0], ["L1-4", 1]], [["L2-2", 1], ["L2-1", 1], ["L2-4", 1], ["L2-3", 1]], [["L4-2", 1], ["L4-1", 1]], [["L6-1", 1]] ] },
  { n: 16, round1: [[1, 16], [8, 9], [4, 13], [5, 12], [2, 15], [7, 10], [3, 14], [6, 11]], drops: [ [["L1-1", 0], ["L1-1", 1], ["L1-2", 0], ["L1-2", 1], ["L1-3", 0], ["L1-3", 1], ["L1-4", 0], ["L1-4", 1]], [["L2-2", 1], ["L2-1", 1], ["L2-4", 1], ["L2-3", 1]], [["L4-2", 1], ["L4-1", 1]], [["L6-1", 1]] ] },
] as const;

describe("vanilla double-elimination bracket", () => {
  it("parses old and attributed score results", () => {
    const legacy = { matchId: "W1-1", players: [0, 1], winnerSide: 0, seq: 1 };
    const current = { ...legacy, scores: [7, 3], enteredAt: "2026-10-28T00:00:00.000Z", enteredBy: "Meisam", changedAt: "2026-10-28T00:05:00.000Z", changedBy: "Meisam" };
    expect(parseDoubleEliminationResults([legacy])).toEqual([legacy]);
    expect(parseDoubleEliminationResults([current])).toEqual([current]);
  });

  it("keeps later results when only a score changes", () => {
    const state = playUntilLuckyLoserReady(8);
    const previous = state.results[0];
    const edited = recordDoubleEliminationResult(state, previous.matchId, previous.winnerSide, [7, 4], { at: "2026-10-28T00:05:00.000Z", by: "Meisam" });
    expect(edited.results.map((result) => result.matchId).sort()).toEqual(state.results.map((result) => result.matchId).sort());
    expect(edited.results.find((result) => result.matchId === previous.matchId)?.scores).toEqual([7, 4]);
  });

  it("keeps first-entry attribution and records who changed the winner", () => {
    const state = buildDoubleElimination(seedOrder(4));
    const first = recordDoubleEliminationResult(state, "W1-1", 0, undefined, { at: "2026-10-28T00:00:00.000Z", by: "Meisam" });
    const changed = recordDoubleEliminationResult(first, "W1-1", 1, undefined, { at: "2026-10-28T00:05:00.000Z", by: "Alex" });
    expect(changed.results[0]).toMatchObject({ enteredAt: "2026-10-28T00:00:00.000Z", enteredBy: "Meisam", changedAt: "2026-10-28T00:05:00.000Z", changedBy: "Alex" });
  });

  function playUntilLuckyLoserReady(count: number) {
    let state = buildDoubleElimination(seedOrder(count));
    for (let guard = 0; state.matches.find((match) => match.id === "LL")?.status !== "luckyReady" && guard < 300; guard++) {
      const next = state.matches.find((match) => match.status === "ready" && match.id !== "LL");
      if (!next) break;
      state = recordDoubleEliminationResult(state, next.id, 0);
    }
    return state;
  }

  it.each([3, 4, 5, 8, 16])("makes the lucky loser ready in result entry order for %i players", (count) => {
    const state = playUntilLuckyLoserReady(count);
    const ll = state.matches.find((match) => match.id === "LL")!;
    if (count === 3) {
      expect(ll.status).toBe("waiting");
      return;
    }
    expect(ll.status).toBe("luckyReady");
    const lossOrder: number[] = [];
    const losses = new Map<number, number>();
    for (const result of [...state.results].sort((a, b) => a.seq - b.seq)) {
      const match = state.matches.find((candidate) => candidate.id === result.matchId)!;
      if (match.bracket === "final" || match.bracket === "reset") continue;
      const loser = match.slots[1 - result.winnerSide];
      if (typeof loser !== "number") continue;
      const count = (losses.get(loser) ?? 0) + 1;
      losses.set(loser, count);
      if (count === 2) lossOrder.push(loser);
    }
    expect(ll.slots).toEqual(lossOrder.slice(0, 2));
  });

  it("drops a lucky loser result when a correction changes the pair", () => {
    const state = playUntilLuckyLoserReady(8);
    const saved = recordDoubleEliminationLuckyLoserResult(state, 0, 7);
    const previous = state.results.find((result) => result.matchId !== "LL")!;
    const corrected = recordDoubleEliminationResult(saved, previous.matchId, (1 - previous.winnerSide) as 0 | 1);
    expect(corrected.results.some((result) => result.matchId === "LL")).toBe(false);
  });

  it("keeps the final and reset losers out of the lucky loser pair", () => {
    let state = playUntilLuckyLoserReady(4);
    const originalPair = state.matches.find((match) => match.id === "LL")!.slots;
    while (state.matches.find((match) => match.id === "F")?.status !== "done") {
      const next = state.matches.find((match) => match.status === "ready" && match.id !== "LL");
      if (!next) break;
      state = recordDoubleEliminationResult(state, next.id, 0);
    }
    state = recordDoubleEliminationResult(state, "F", 1);
    const final = state.matches.find((match) => match.id === "F")!;
    const finalLoser = final.slots[1 - final.winnerSide!] as number;
    expect(originalPair).not.toContain(finalLoser);
    expect(state.matches.find((match) => match.id === "LL")!.slots).toEqual(originalPair);
    expect(state.matches.find((match) => match.id === "R")?.status).toBe("ready");
    state = recordDoubleEliminationResult(state, "R", 0);
    const reset = state.matches.find((match) => match.id === "R")!;
    expect(originalPair).not.toContain(reset.slots[1]);
  });

  it("keeps the lucky loser result outside standings and the bracket, and requires a length", () => {
    const ready = playUntilLuckyLoserReady(8);
    expect(() => recordDoubleEliminationLuckyLoserResult(ready, 0, 0)).toThrow(/match length/);
    const before = doubleEliminationStandings(ready);
    const played = recordDoubleEliminationLuckyLoserResult(ready, 0, 7);
    expect(played.results.find((result) => result.matchId === "LL")?.matchLength).toBe(7);
    expect(doubleEliminationStandings(played)).toEqual(before);
    expect(played.matches.find((match) => match.id === "F")?.status).toBe(ready.matches.find((match) => match.id === "F")?.status);
    expect(replayDoubleElimination(seedOrder(8), ready.results, [], false, false, false, false).matches.find((match) => match.id === "LL")?.status).toBe("waiting");
    const skipped = replayDoubleElimination(seedOrder(8), ready.results, [], false, false, false, true, true);
    expect(skipped.matches.find((match) => match.id === "LL")?.status).toBe("skipped");
    expect(replayDoubleElimination(seedOrder(8), ready.results, [], false, false, false, true, false).matches.find((match) => match.id === "LL")?.status).toBe("luckyReady");
  });

  describe("organiser's lucky-loser pick (#420)", () => {
    // Plays on past the automatic pair until a third player is out, so the
    // pick's later player goes out after LL first filled.
    function playUntilThreeOut() {
      let state = playUntilLuckyLoserReady(8);
      for (let guard = 0; (state.outOrder?.length ?? 0) < 3 && guard < 300; guard++) {
        const next = state.matches.find((match) => match.status === "ready" && match.id !== "LL");
        if (!next) break;
        state = recordDoubleEliminationResult(state, next.id, 0);
      }
      return state;
    }
    const llOf = (state: DoubleEliminationState) => state.matches.find((match) => match.id === "LL")!;
    const replayWith = (results: DoubleEliminationState["results"], pick: [number, number] | null) =>
      replayDoubleElimination(seedOrder(8), results, [], false, false, false, true, false, pick);

    it("uses the picked pair, ordered by when they went out, even when one went out after LL filled", () => {
      const state = playUntilThreeOut();
      const [first, second, third] = state.outOrder!;
      expect(llOf(state).slots).toEqual([first, second]);
      const picked = replayWith(state.results, [third, first]);
      expect(llOf(picked).slots).toEqual([first, third]);
      expect(llOf(picked).status).toBe("luckyReady");
      expect(picked.luckyLoserPick).toEqual([third, first]);
    });

    it("gives today's pair without a pick", () => {
      const state = playUntilThreeOut();
      expect(llOf(replayWith(state.results, null)).slots).toEqual(state.outOrder!.slice(0, 2));
      expect(llOf(replayDoubleElimination(seedOrder(8), state.results, [])).slots).toEqual(state.outOrder!.slice(0, 2));
    });

    it("falls back to the automatic pair when a picked player is no longer out", () => {
      const state = playUntilThreeOut();
      const [first, second, third] = state.outOrder!;
      const last = [...state.results].sort((a, b) => b.seq - a.seq)[0];
      const undone = replayWith(state.results.filter((result) => result !== last), [first, third]);
      expect(undone.outOrder).toEqual([first, second]);
      expect(llOf(undone).slots).toEqual([first, second]);
    });

    it("ignores the pick while the lucky loser is off", () => {
      const state = playUntilThreeOut();
      const [first, , third] = state.outOrder!;
      const off = replayDoubleElimination(seedOrder(8), state.results, [], false, false, false, false, false, [first, third]);
      expect(llOf(off).status).toBe("waiting");
    });

    it("checks a lucky-loser result against the picked pair", () => {
      const state = playUntilThreeOut();
      const [first, second, third] = state.outOrder!;
      const seq = Math.max(...state.results.map((result) => result.seq)) + 1;
      const pickedResult = { matchId: "LL", players: [first, third] as [number, number], winnerSide: 0 as const, seq, matchLength: 5 };
      const autoResult = { ...pickedResult, players: [first, second] as [number, number] };
      expect(replayWith([...state.results, pickedResult], [first, third]).results.some((result) => result.matchId === "LL")).toBe(true);
      expect(replayWith([...state.results, pickedResult], null).results.some((result) => result.matchId === "LL")).toBe(false);
      expect(replayWith([...state.results, autoResult], [first, third]).results.some((result) => result.matchId === "LL")).toBe(false);
      const recorded = recordDoubleEliminationLuckyLoserResult(replayWith(state.results, [third, first]), 1, 5);
      expect(recorded.results.find((result) => result.matchId === "LL")?.players).toEqual([first, third]);
      expect(llOf(recorded).status).toBe("done");
    });
  });

  it("ignores the One-loss-final skip when a two-player bracket has no One-loss final", () => {
    const state = replayDoubleElimination([0, 1], [], [], false, true);
    expect(state.matches.some(isOneLossFinal)).toBe(false);
    expect(state.oneLossFinalSkipped).toBe(false);
    expect(doubleEliminationStandings(state)).toEqual([]);
  });

  it.each([6, 11, 21])("moves a one-loss slot and a swap back restores it for %i players", (n) => {
    let state = buildDoubleElimination(seedOrder(n));
    for (const match of state.matches.filter((m) => m.bracket === "winners" && m.round === 1 && m.status === "ready")) state = recordDoubleEliminationResult(state, match.id, 0);
    const open = state.matches.filter((m) => m.bracket === "losers" && m.round === 2 && m.status === "waiting" && typeof m.slots[0] === "number");
    expect(open.length).toBeGreaterThan(1);
    const [a, b] = open;
    const automatic = a.slots[0];
    state = recordDoubleEliminationMove(state, a.id, 0, b.id, 0);
    expect(state.matches.find((m) => m.id === a.id)?.slots[0]).toBe(b.slots[0]);
    expect(state.moves).toHaveLength(1);
    const replayed = replayDoubleElimination(seedOrder(n), state.results, state.moves ?? []);
    expect(replayed.matches.find((m) => m.id === a.id)?.slots[0]).toBe(b.slots[0]);
    // § 8: no Undo move; putting the player back is another move.
    state = recordDoubleEliminationMove(state, a.id, 0, b.id, 0);
    expect(state.matches.find((m) => m.id === a.id)?.slots[0]).toBe(automatic);
    expect(state.moves).toHaveLength(2);
  });

  it.each([8, 11, 21])("moves across one-loss columns for %i players", (n) => {
    let state = buildDoubleElimination(seedOrder(n));
    for (const match of state.matches.filter((m) => m.bracket === "winners" && m.round === 1 && m.status === "ready")) state = recordDoubleEliminationResult(state, match.id, 0);
    const targetChoice = state.matches.flatMap((source) => ([0, 1] as const).flatMap((sourceSide) => state.matches.flatMap((match) => ([0, 1] as const).map((side) => ({ source, sourceSide, match, side }))))).find(({ source, sourceSide, match, side }) => source.bracket === "losers" && ["ready", "waiting"].includes(source.status) && typeof source.slots[sourceSide] === "number" && match.bracket === "losers" && match.round > source.round && match.status === "waiting" && match.slots[side] === null && doubleEliminationMoveAllowed(state, source.id, sourceSide, match.id, side));
    expect(targetChoice).toBeDefined();
    const { source, sourceSide, match: target, side } = targetChoice!;
    const targetEntry = doubleEliminationEntryArrow(state.matches, state.sources, target.id, side);
    const moved = recordDoubleEliminationMove(state, source.id, sourceSide, target.id, side);
    expect(moved.moves).toHaveLength(1);
    expect(moved.matches.find((m) => m.id === target.id)?.slots[side]).toBe(source.slots[sourceSide]);
    // #427: the two drop-down arrows swap destinations; for a player who came through a bye, that arrow lands in the hidden bye box.
    expect(doubleEliminationEntryArrow(moved.matches, moved.sources, source.id, sourceSide)).toEqual(targetEntry);
    const replayed = replayDoubleElimination(seedOrder(n), moved.results, moved.moves ?? []);
    expect(replayed.matches.find((match) => match.id === source.id)?.slots).toEqual(moved.matches.find((match) => match.id === source.id)?.slots);
  });

  it.each([6, 11, 21])("advances winners from moved one-loss boxes for %i players", (n) => {
    let state = buildDoubleElimination(seedOrder(n));
    let guard = 0;
    while (state.matches.filter((m) => m.bracket === "losers" && m.status === "ready").length < 2 && guard++ < 100) {
      const next = state.matches.find((m) => m.status === "ready");
      if (!next) break;
      state = recordDoubleEliminationResult(state, next.id, 0);
    }
    const [a, b] = state.matches.filter((m) => m.bracket === "losers" && m.status === "ready").slice(0, 2);
    expect(a).toBeDefined(); expect(b).toBeDefined();
    state = recordDoubleEliminationMove(state, a.id, 0, b.id, 0);
    const aWinner = state.matches.find((m) => m.id === a.id)!.slots[0] as number;
    const bWinner = state.matches.find((m) => m.id === b.id)!.slots[0] as number;
    state = recordDoubleEliminationResult(state, a.id, 0);
    state = recordDoubleEliminationResult(state, b.id, 0);
    const aTo = a.winnerTo!; const bTo = b.winnerTo!;
    expect(state.matches.find((m) => m.id === aTo.matchId)?.slots[aTo.side]).toBe(aWinner);
    expect(state.matches.find((m) => m.id === bTo.matchId)?.slots[bTo.side]).toBe(bWinner);
  });

  it("supports a cross-side swap between one-loss boxes", () => {
    let state = buildDoubleElimination(seedOrder(8));
    let guard = 0;
    while (state.matches.filter((m) => m.bracket === "losers" && m.status === "ready").length < 2 && guard++ < 100) {
      const next = state.matches.find((m) => m.status === "ready")!;
      state = recordDoubleEliminationResult(state, next.id, 0);
    }
    const [a, b] = state.matches.filter((m) => m.bracket === "losers" && m.status === "ready").slice(0, 2);
    const from = a.slots[0]; const to = b.slots[1];
    state = recordDoubleEliminationMove(state, a.id, 0, b.id, 1);
    expect(state.matches.find((m) => m.id === a.id)?.slots[0]).toBe(to);
    expect(state.matches.find((m) => m.id === b.id)?.slots[1]).toBe(from);
  });

  it("swaps winners round-one player slots and replays the draw move, and a swap back restores it", () => {
    const base = buildDoubleElimination(seedOrder(8));
    const a = base.matches.find((match) => match.id === "W1-1")!;
    const b = base.matches.find((match) => match.id === "W1-2")!;
    const moved = recordDoubleEliminationMove(base, a.id, 0, b.id, 0);
    expect(moved.matches.find((match) => match.id === a.id)?.slots[0]).toBe(b.slots[0]);
    expect(moved.matches.find((match) => match.id === b.id)?.slots[0]).toBe(a.slots[0]);
    expect(replayDoubleElimination(seedOrder(8), moved.results, moved.moves ?? []).matches.map((match) => match.slots)).toEqual(moved.matches.map((match) => match.slots));
    expect(recordDoubleEliminationMove(moved, a.id, 0, b.id, 0).matches.map((match) => match.slots)).toEqual(base.matches.map((match) => match.slots));
  });

  it("does not allow moving a round-one bye into another box", () => {
    const base = buildDoubleElimination(seedOrder(6));
    const a = base.matches.find((match) => match.id === "W1-1")!;
    const b = base.matches.find((match) => match.id === "W1-2")!;
    expect(doubleEliminationMoveAllowed(base, a.id, 1, b.id, 0)).toBe(false);
    expect(() => recordDoubleEliminationMove(base, a.id, 1, b.id, 0)).toThrow();
  });

  it("reroutes winners-round-two bye advancers between boxes", () => {
    const base = buildDoubleElimination(seedOrder(6));
    const a = base.matches.find((match) => match.id === "W2-1")!;
    const b = base.matches.find((match) => match.id === "W2-2")!;
    const byeWinner = base.matches.find((match) => match.id === "W1-1")!.slots[0] as number;
    const sourceSide = a.slots.findIndex((slot) => slot === byeWinner) as 0 | 1;
    // #427: the other bye advancer's seat. The empty seat waiting for W1-4's winner is no newcomer spot.
    const otherBye = base.matches.find((match) => match.id === "W1-3")!.slots[0] as number;
    const targetSide = b.slots.findIndex((slot) => slot === otherBye) as 0 | 1;
    const player = a.slots[sourceSide];
    const moved = recordDoubleEliminationMove(base, a.id, sourceSide, b.id, targetSide);
    expect(moved.matches.find((match) => match.id === b.id)?.slots[targetSide]).toBe(player);
    expect(moved.matches.find((match) => match.id === a.id)?.slots[sourceSide]).toBe(otherBye);
    expect(replayDoubleElimination(seedOrder(6), moved.results, moved.moves ?? []).matches.map((match) => match.slots)).toEqual(moved.matches.map((match) => match.slots));
    expect(recordDoubleEliminationMove(moved, a.id, sourceSide, b.id, targetSide).matches.map((match) => match.slots)).toEqual(base.matches.map((match) => match.slots));
  });

  it("refuses winners moves across brackets, after play, outside rounds one and two, and after a bye advancer played", () => {
    const state = buildDoubleElimination(seedOrder(8));
    expect(doubleEliminationMoveAllowed(state, "W1-1", 0, "L1-1", 0)).toBe(false);
    expect(doubleEliminationMoveAllowed(state, "W2-1", 0, "W3-1", 0)).toBe(false);
    const playedR1 = recordDoubleEliminationResult(state, "W1-1", 0);
    expect(doubleEliminationMoveAllowed(playedR1, "W1-1", 0, "W1-2", 0)).toBe(false);
    const six = buildDoubleElimination(seedOrder(6));
    const byeWinner = six.matches.find((match) => match.id === "W1-1")!.slots[0] as number;
    const afterByePlayerPlayed = recordDoubleEliminationResult(recordDoubleEliminationResult(six, "W1-2", 0), "W2-1", 0);
    expect(doubleEliminationMoveAllowed(afterByePlayerPlayed, "W1-1", 1, "W1-2", 0)).toBe(false);
    expect(byeWinner).toBe(0);
  });

  it("accepts player swaps in one ordered batch, replays them, and rejects a bye as a move endpoint", () => {
    const base = buildDoubleElimination(seedOrder(5));
    const swaps = [
      { matchAId: "W1-1", sideA: 0 as const, matchBId: "W1-2", sideB: 0 as const },
      // #427: W1-3's and W1-4's bye advancers share W2-2, so swapping them is refused (it only flips W2-2); swap W1-3's with a drawn W1-2 player.
      { matchAId: "W1-3", sideA: 0 as const, matchBId: "W1-2", sideB: 1 as const },
    ];
    expect(doubleEliminationMoveAllowed(base, "W1-3", 0, "W1-4", 0)).toBe(false);
    const moved = recordDoubleEliminationMoves(base, swaps);
    expect(moved.moves).toHaveLength(2);
    expect(moved.matches.map((match) => match.slots)).toEqual(replayDoubleElimination(seedOrder(5), moved.results, moved.moves ?? []).matches.map((match) => match.slots));
    expect(doubleEliminationMoveAllowed(base, "W1-1", 1, "W1-2", 0)).toBe(false);
    expect(() => recordDoubleEliminationMove(base, "W1-1", 1, "W1-2", 0)).toThrow();
    expect(base.matches.filter((match) => match.bracket === "winners" && match.round === 1).every((match) => !(match.slots[0] === "bye" && match.slots[1] === "bye"))).toBe(true);
  });

  it("refuses moves from the winners side, into a played match, or involving byes", () => {
    let state = buildDoubleElimination(seedOrder(8));
    for (const match of state.matches.filter((m) => m.bracket === "winners" && m.round === 1 && m.status === "ready")) state = recordDoubleEliminationResult(state, match.id, 0);
    state = recordDoubleEliminationResult(state, "L1-1", 0);
    expect(() => recordDoubleEliminationMove(state, "W1-1", 0, "L2-1", 0)).toThrow();
    expect(() => recordDoubleEliminationMove(state, "L1-1", 0, "L1-2", 0)).toThrow();
    expect(() => recordDoubleEliminationMove(buildDoubleElimination(seedOrder(6)), "L1-1", 1, "L1-2", 0)).toThrow();
  });

  it("refuses a move into a slot fed by the moved player's own match", () => {
    let state = buildDoubleElimination(seedOrder(8));
    for (const match of state.matches.filter((m) => m.bracket === "winners" && m.round === 1 && m.status === "ready")) state = recordDoubleEliminationResult(state, match.id, 0);
    expect(doubleEliminationMoveAllowed(state, "L1-1", 0, "L2-1", 0)).toBe(false);
    expect(() => recordDoubleEliminationMove(state, "L1-1", 0, "L2-1", 0)).toThrow();
  });

  it.each([8, 11, 21])("refuses an empty-slot move fed by a transitive descendant for %i players", (n) => {
    const base = buildDoubleElimination(seedOrder(n));
    const open = base.matches.filter((match) => match.bracket === "losers" && ["ready", "waiting"].includes(match.status) && !match.slots.includes("bye"));
    const [source, intermediate, target] = open;
    const sideA = source.slots.findIndex((slot) => typeof slot === "number") as DoubleEliminationSide;
    const sideB = target.slots.findIndex((slot) => slot === null) as DoubleEliminationSide;
    const state = {
      ...base,
      sources: [
        ...base.sources.filter((route) => !(route.matchId === target.id && route.side === sideB)),
        { matchId: intermediate.id, side: 0 as const, sourceMatchId: source.id, take: "winner" as const },
        { matchId: target.id, side: sideB, sourceMatchId: intermediate.id, take: "loser" as const },
      ],
    };
    expect(doubleEliminationMoveAllowed(state, source.id, sideA, target.id, sideB)).toBe(false);
    expect(() => recordDoubleEliminationMove(state, source.id, sideA, target.id, sideB)).toThrow();
  });

  it("recomputes both match statuses after moving a player", () => {
    // #427: a W2-1 loser (L2-2 s1) moves into the empty L2-1 s1 seat that waits for W2-2's loser.
    let state = buildDoubleElimination(seedOrder(8));
    for (const id of ["W1-1", "W1-2", "W1-3", "W1-4", "L1-1", "W2-1"]) state = recordDoubleEliminationResult(state, id, 0);
    expect(state.matches.find((m) => m.id === "L2-1")?.slots).toEqual([expect.any(Number), null]);
    expect(state.matches.find((m) => m.id === "L2-2")?.slots).toEqual([null, expect.any(Number)]);
    expect(doubleEliminationMoveAllowed(state, "L2-2", 1, "L2-1", 1)).toBe(true);
    const moved = recordDoubleEliminationMove(state, "L2-2", 1, "L2-1", 1);
    expect(moved.matches.find((m) => m.id === "L2-2")?.status).toBe("waiting");
    expect(moved.matches.find((m) => m.id === "L2-1")?.status).toBe("ready");
  });

  it.each([6, 8, 11, 21])("preserves exact one-loss swaps and chart names for %i players across three stages", (n) => {
    let first = buildDoubleElimination(seedOrder(n));
    for (const match of first.matches.filter((m) => m.bracket === "winners" && m.round === 1 && m.status === "ready")) first = recordDoubleEliminationResult(first, match.id, 0);
    let partPlayed = first;
    const firstLoser = partPlayed.matches.find((m) => m.bracket === "losers" && m.status === "ready");
    if (firstLoser) partPlayed = recordDoubleEliminationResult(partPlayed, firstLoser.id, 0);
    let mostPlayed = partPlayed;
    for (let guard = 0; guard < 100; guard++) {
      const readyLosers = mostPlayed.matches.filter((m) => m.bracket === "losers" && m.status === "ready");
      if (readyLosers.length <= 2) break;
      mostPlayed = recordDoubleEliminationResult(mostPlayed, readyLosers[0].id, 0);
    }
    const names = seedOrder(n).map((player) => `Player ${player + 1}`);
    for (const stage of [first, partPlayed, mostPlayed]) {
      const eligible = stage.matches.filter((match) => match.bracket === "losers" && ["ready", "waiting"].includes(match.status));
      for (const a of eligible) for (const sideA of [0, 1] as const) {
        if (typeof a.slots[sideA] !== "number") continue;
        for (const b of eligible) for (const sideB of [0, 1] as const) {
          if (a.id === b.id || typeof b.slots[sideB] !== "number" || !doubleEliminationMoveAllowed(stage, a.id, sideA, b.id, sideB)) continue;
          const moved = recordDoubleEliminationMove(stage, a.id, sideA, b.id, sideB);
          const aAfter = moved.matches.find((match) => match.id === a.id)!;
          const bAfter = moved.matches.find((match) => match.id === b.id)!;
          expect(aAfter.slots[sideA]).toBe(b.slots[sideB]);
          expect(bAfter.slots[sideB]).toBe(a.slots[sideA]);
          expect(aAfter.status).toBe(a.status);
          expect(bAfter.status).toBe(b.status);
          for (const before of stage.matches) {
            const after = moved.matches.find((match) => match.id === before.id)!;
            if (before.id === a.id) expect(after.slots.map((slot, side) => side === sideA ? slot : before.slots[side])).toEqual(before.slots.map((slot, side) => side === sideA ? b.slots[sideB] : slot));
            else if (before.id === b.id) expect(after.slots.map((slot, side) => side === sideB ? slot : before.slots[side])).toEqual(before.slots.map((slot, side) => side === sideB ? a.slots[sideA] : slot));
            // #427: a hidden bye box on a moved player's chain passes the new player on; every other box is untouched.
            else if (!before.slots.includes("bye")) { expect(after.slots).toEqual(before.slots); expect(after.status).toBe(before.status); }
          }
          const chart = tournamentChart(moved, names).flatMap((section) => section.boxes);
          expect(chart.find((box) => box.id === a.id)?.names[sideA]).toBe(names[b.slots[sideB] as number]);
          expect(chart.find((box) => box.id === b.id)?.names[sideB]).toBe(names[a.slots[sideA] as number]);
        }
      }
    }
  });

  it("allows moves across one-loss columns and replays them after an earlier result changes", () => {
    // #427: a W2-1 loser (column 2) swaps with a W1-3 loser (column 1); both are newcomers.
    let state = buildDoubleElimination(seedOrder(8));
    for (const id of ["W1-1", "W1-2", "W1-3", "W1-4", "W2-1"]) state = recordDoubleEliminationResult(state, id, 0);
    const from = state.matches.find((m) => m.id === "L2-2")!.slots[1];
    const to = state.matches.find((m) => m.id === "L1-2")!.slots[0];
    state = recordDoubleEliminationMove(state, "L2-2", 1, "L1-2", 0);
    expect(state.matches.find((m) => m.id === "L1-2")?.slots[0]).toBe(from);
    expect(state.matches.find((m) => m.id === "L2-2")?.slots[1]).toBe(to);
    const changed = recordDoubleEliminationResult(state, "W1-4", 1);
    expect(changed.moves).toHaveLength(1);
    expect(changed.matches.find((m) => m.id === "L1-2")?.slots[0]).toBe(from);
    expect(changed.matches.find((m) => m.id === "L1-2")?.slots[1]).toBe(changed.matches.find((m) => m.id === "W1-4")!.slots[0]);
  });
  it.each(bracketFixtures)("matches independent seed and loser-drop fixture for $n players", ({ n, round1: expectedRound1, drops }) => {
    expect(round1(n)).toEqual(expectedRound1);
    const state = buildDoubleElimination(seedOrder(n));
    const winnerRounds = [...new Set(state.matches.filter((m) => m.bracket === "winners").map((m) => m.round))];
    expect(winnerRounds.map((round) => state.matches
      .filter((m) => m.bracket === "winners" && m.round === round)
      .map((m) => [m.loserTo?.matchId, m.loserTo?.side]))).toEqual(drops);
    const size = 2 ** Math.ceil(Math.log2(n));
    expect(buildDoubleElimination(seedOrder(n)).matches.filter((m) => m.bracket === "winners" && m.round === 1 && m.status === "bye")).toHaveLength(size - n);
  });

  it("assigns literal places through a complete eight-player bracket", () => {
    let state = buildDoubleElimination(seedOrder(8));
    let next = 0;
    while (state.matches.some((m) => m.bracket !== "final" && m.bracket !== "reset" && m.status === "ready")) {
      const match = state.matches.find((m) => m.bracket !== "final" && m.bracket !== "reset" && m.status === "ready")!;
      state = recordDoubleEliminationResult(state, match.id, (next++ % 2) as 0 | 1);
    }
    const final = state.matches.find((m) => m.id === "F")!;
    state = recordDoubleEliminationResult(state, final.id, 1);
    const reset = state.matches.find((m) => m.id === "R")!;
    state = recordDoubleEliminationResult(state, reset.id, 0);
    expect(doubleEliminationStandings(state)).toEqual([
      { place: 1, player: 7 }, { place: 2, player: 5 },
      { place: 3, player: 0 }, { place: 4, player: 4 },
      { place: 5, player: 1 }, { place: 5, player: 2 },
      { place: 7, player: 3 }, { place: 7, player: 6 },
    ]);
  });

  it.each([4, 5, 6, 8, 11, 16])("replays %i players through a bracket reset", (n) => {
    let state = buildDoubleElimination(seedOrder(n));
    let side: 0 | 1 = 0;
    while (state.matches.some((m) => m.bracket !== "final" && m.bracket !== "reset" && m.status === "ready")) {
      const next = state.matches.find((m) => m.bracket !== "final" && m.bracket !== "reset" && m.status === "ready")!;
      state = recordDoubleEliminationResult(state, next.id, side);
      side = side === 0 ? 1 : 0;
    }
    expect(state.matches.find((m) => m.id === "F")?.status).toBe("ready");
    const final = state.matches.find((m) => m.id === "F")!;
    state = recordDoubleEliminationResult(state, final.id, 1);
    expect(state.matches.find((m) => m.id === "R")?.status).toBe("ready");
    const reset = state.matches.find((m) => m.id === "R")!;
    state = recordDoubleEliminationResult(state, reset.id, 1);
    expect(doubleEliminationStandings(state).slice(0, 2).map((row) => row.place)).toEqual([1, 2]);
    expect(new Set(doubleEliminationStandings(state).slice(0, 2).map((row) => row.player)).size).toBe(2);
  });

  it("clears downstream results after changing an earlier result", () => {
    let state = buildDoubleElimination(seedOrder(4));
    state = recordDoubleEliminationResult(state, "W1-1", 0);
    state = recordDoubleEliminationResult(state, "W1-2", 0);
    state = recordDoubleEliminationResult(state, "W2-1", 0);
    state = recordDoubleEliminationResult(state, "W1-1", 1);
    expect(state.results.map((result) => result.matchId)).toEqual(["W1-1", "W1-2"]);
    expect(state.matches.find((match) => match.id === "W2-1")?.status).toBe("ready");
    state = clearDoubleEliminationResult(state, "W1-1");
    expect(state.results.map((result) => result.matchId)).toEqual(["W1-2"]);
  });

  it("skips and restores a waiting final, showing first place before the one-loss winner is known", () => {
    let state = buildDoubleElimination(seedOrder(8));
    while (state.matches.some((match) => match.bracket === "winners" && match.status === "ready")) {
      const match = state.matches.find((item) => item.bracket === "winners" && item.status === "ready")!;
      state = recordDoubleEliminationResult(state, match.id, 0);
    }
    const finalist = state.matches.find((match) => match.id === "F")!;
    expect(finalist.status).toBe("waiting");
    expect(typeof finalist.slots[0]).toBe("number");
    expect(finalist.slots[1]).toBeNull();

    const skipped = replayDoubleElimination(seedOrder(8), state.results, [], true);
    expect(skipped.matches.find((match) => match.id === "F")?.status).toBe("skipped");
    expect(skipped.matches.find((match) => match.id === "R")?.status).toBe("skipped");
    expect(doubleEliminationStandings(skipped).find((standing) => standing.place === 1)?.player).toBe(finalist.slots[0]);
    expect(doubleEliminationStandings(skipped).some((standing) => standing.place === 2)).toBe(false);

    const restored = replayDoubleElimination(seedOrder(8), state.results, [], false);
    expect(restored.finalSkipped).toBe(false);
    expect(restored.matches.find((match) => match.id === "F")?.status).toBe("waiting");
  });

  it("places both finalists first and second when the one-loss row is complete", () => {
    let state = buildDoubleElimination(seedOrder(8));
    let side: 0 | 1 = 0;
    while (state.matches.some((match) => match.bracket !== "final" && match.bracket !== "reset" && match.status === "ready")) {
      const match = state.matches.find((item) => item.bracket !== "final" && item.bracket !== "reset" && item.status === "ready")!;
      state = recordDoubleEliminationResult(state, match.id, side);
      side = side === 0 ? 1 : 0;
    }
    const final = state.matches.find((match) => match.id === "F")!;
    const skipped = replayDoubleElimination(seedOrder(8), state.results, [], true);
    expect(final.status).toBe("ready");
    expect(doubleEliminationStandings(skipped).slice(0, 2)).toEqual([
      { place: 1, player: final.slots[0] },
      { place: 2, player: final.slots[1] },
    ]);
    expect(skipped.matches.find((match) => match.id === "F")?.status).toBe("skipped");
    expect(skipped.matches.find((match) => match.id === "R")?.status).toBe("skipped");
  });

  it("does not skip a final that already has a result", () => {
    let state = buildDoubleElimination(seedOrder(4));
    while (state.matches.some((match) => match.bracket !== "final" && match.bracket !== "reset" && match.status === "ready")) {
      const match = state.matches.find((item) => item.bracket !== "final" && item.bracket !== "reset" && item.status === "ready")!;
      state = recordDoubleEliminationResult(state, match.id, 0);
    }
    state = recordDoubleEliminationResult(state, "F", 0);
    const replayed = replayDoubleElimination(seedOrder(4), state.results, [], true);
    expect(replayed.matches.find((match) => match.id === "F")?.status).toBe("done");
    expect(replayed.finalSkipped).toBe(false);
    expect(doubleEliminationStandings(replayed).slice(0, 2).map((standing) => standing.place)).toEqual([1, 2]);
  });

  it.each([6, 8])("can stop after the Unbeaten final for %i players and restore both skip modes independently", (n) => {
    const seed = seedOrder(n);
    let state = buildDoubleElimination(seed);
    const oneLossFinalId = state.matches.find((match) => match.bracket === "losers" && match.winnerTo?.matchId === "F" && match.winnerTo.side === 1)!.id;
    const fromStart = replayDoubleElimination(seed, [], [], false, true);
    expect(fromStart.matches.find((match) => match.id === oneLossFinalId)?.status).toBe("skipped");
    expect(fromStart.matches.find((match) => match.id === "F")?.status).toBe("skipped");
    expect(fromStart.matches.find((match) => match.id === "R")?.status).toBe("skipped");
    expect(doubleEliminationStandings(fromStart)).toEqual([]);

    while (state.matches.some((match) => match.bracket === "winners" && match.status === "ready")) {
      const match = state.matches.find((item) => item.bracket === "winners" && item.status === "ready")!;
      state = recordDoubleEliminationResult(state, match.id, 0);
    }
    const unbeatenFinal = state.matches.find((match) => match.winnerTo?.matchId === "F" && match.winnerTo.side === 0)!;
    const unbeatenResult = state.results.find((result) => result.matchId === unbeatenFinal.id)!;
    const a = unbeatenFinal.slots[unbeatenResult.winnerSide] as number;
    const b = unbeatenFinal.slots[1 - unbeatenResult.winnerSide] as number;
    const afterUnbeatenFinal = replayDoubleElimination(seed, state.results, [], false, true);
    expect(doubleEliminationStandings(afterUnbeatenFinal)).toEqual([{ place: 1, player: a }, { place: 2, player: b }]);

    while (state.matches.some((match) => match.bracket === "losers" && match.id !== oneLossFinalId && match.status === "ready")) {
      const match = state.matches.find((item) => item.bracket === "losers" && item.id !== oneLossFinalId && item.status === "ready")!;
      state = recordDoubleEliminationResult(state, match.id, 0);
    }
    const oneLossFinal = state.matches.find((match) => match.id === oneLossFinalId)!;
    const c = oneLossFinal.slots.find((player) => typeof player === "number" && player !== b) as number;
    const fullPlaces = doubleEliminationStandings(replayDoubleElimination(seed, state.results, [], false, true));
    expect(fullPlaces.slice(0, 3)).toEqual([{ place: 1, player: a }, { place: 2, player: b }, { place: 3, player: c }]);
    expect(fullPlaces.filter((row) => row.place >= 4).every((row) => row.place >= 4)).toBe(true);

    const restored = replayDoubleElimination(seed, state.results, [], false, false);
    expect(restored.matches.find((match) => match.id === oneLossFinalId)?.status).toBe("ready");
    expect(restored.matches.find((match) => match.id === "F")?.status).not.toBe("skipped");

    const withFinalOnly = replayDoubleElimination(seed, state.results, [], true, true);
    const restoredOneLoss = replayDoubleElimination(seed, withFinalOnly.results, [], true, false);
    expect(restoredOneLoss.matches.find((match) => match.id === oneLossFinalId)?.status).toBe("ready");
    expect(restoredOneLoss.matches.find((match) => match.id === "F")?.status).toBe("skipped");
    expect(restoredOneLoss.matches.find((match) => match.id === "R")?.status).toBe("skipped");
  });

  it.each([6, 8])("does not apply the One-loss-final skip after that match has a result for %i players", (n) => {
    const seed = seedOrder(n);
    let state = buildDoubleElimination(seed);
    const oneLossFinalId = state.matches.find((match) => match.bracket === "losers" && match.winnerTo?.matchId === "F" && match.winnerTo.side === 1)!.id;
    while (state.matches.some((match) => match.bracket !== "final" && match.bracket !== "reset" && match.status === "ready")) {
      const match = state.matches.find((item) => item.bracket !== "final" && item.bracket !== "reset" && item.status === "ready")!;
      state = recordDoubleEliminationResult(state, match.id, 0);
    }
    state = recordDoubleEliminationResult(state, oneLossFinalId, 0);
    const replayed = replayDoubleElimination(seed, state.results, [], false, true);
    expect(replayed.matches.find((match) => match.id === oneLossFinalId)?.status).toBe("done");
    expect(replayed.oneLossFinalSkipped).toBe(false);
    expect(replayed.matches.find((match) => match.id === "F")?.status).not.toBe("skipped");
  });

  it.each([4, 6, 8])("can stop before the One-loss semi for %i players and award joint thirds", (n) => {
    const seed = seedOrder(n);
    const start = replayDoubleElimination(seed, [], [], false, false, true);
    const semi = start.matches.find((match) => isOneLossSemi(start, match))!;
    const oneLossFinal = start.matches.find(isOneLossFinal)!;
    expect(semi).toBeDefined();
    expect(semi.status).toBe("skipped");
    expect(oneLossFinal.status).toBe("skipped");
    expect(start.matches.find((match) => match.id === "F")?.status).toBe("skipped");
    expect(start.matches.find((match) => match.id === "R")?.status).toBe("skipped");

    let state = start;
    while (state.matches.some((match) => match.bracket === "winners" && match.status === "ready")) {
      const match = state.matches.find((item) => item.bracket === "winners" && item.status === "ready")!;
      state = recordDoubleEliminationResult(state, match.id, 0) as typeof state;
    }
    const unbeatenFinal = state.matches.find((match) => match.winnerTo?.matchId === "F" && match.winnerTo.side === 0)!;
    const finalResult = state.results.find((result) => result.matchId === unbeatenFinal.id)!;
    const a = unbeatenFinal.slots[finalResult.winnerSide] as number;
    const b = unbeatenFinal.slots[1 - finalResult.winnerSide] as number;
    const afterUnbeatenFinal = doubleEliminationStandings(state);
    expect(afterUnbeatenFinal.slice(0, 2)).toEqual([{ place: 1, player: a }, { place: 2, player: b }]);
    const semiAfterFinal = state.matches.find((match) => isOneLossSemi(state, match))!;
    if (semiAfterFinal.slots.every((player): player is number => typeof player === "number")) {
      expect(afterUnbeatenFinal.slice(2, 4)).toEqual(semiAfterFinal.slots.map((player) => ({ place: 3, player })));
    }

    while (state.matches.some((match) => match.bracket === "losers" && match.status === "ready")) {
      const match = state.matches.find((item) => item.bracket === "losers" && item.status === "ready")!;
      state = recordDoubleEliminationResult(state, match.id, 0) as typeof state;
    }
    const skippedSemi = state.matches.find((match) => isOneLossSemi(state, match))!;
    const thirds = skippedSemi.slots.filter((player): player is number => typeof player === "number");
    expect(thirds).toHaveLength(2);
    const standings = doubleEliminationStandings(state);
    expect(standings.slice(0, 4)).toEqual([
      { place: 1, player: a },
      { place: 2, player: b },
      { place: 3, player: thirds[0] },
      { place: 3, player: thirds[1] },
    ]);
    expect(standings.slice(4).every((standing) => standing.place >= 5)).toBe(true);

    const restored = replayDoubleElimination(seed, state.results, [], false, false, false);
    expect(restored.oneLossSemiSkipped).toBe(false);
    expect(restored.matches.find((match) => match.id === skippedSemi.id)?.status).toBe("ready");
    const restoredToOneLossFinalSkip = replayDoubleElimination(seed, state.results, [], false, true, false);
    expect(restoredToOneLossFinalSkip.matches.find(isOneLossFinal)?.status).toBe("skipped");
  });

  it("shows only known semifinal places while the One-loss semi slots are unresolved", () => {
    const seed = seedOrder(8);
    let state = replayDoubleElimination(seed, [], [], false, false, true);
    while (state.matches.some((match) => match.bracket === "winners" && match.status === "ready")) {
      const match = state.matches.find((item) => item.bracket === "winners" && item.status === "ready")!;
      state = recordDoubleEliminationResult(state, match.id, 0) as typeof state;
    }
    const unbeatenFinal = state.matches.find((match) => match.winnerTo?.matchId === "F" && match.winnerTo.side === 0)!;
    state = recordDoubleEliminationResult(state, unbeatenFinal.id, 0) as typeof state;
    expect(doubleEliminationStandings(state).map((standing) => standing.place)).toEqual([1, 2]);
  });

  it("keeps 8-player places stable while each One-loss round is partly played", () => {
    let state = buildDoubleElimination(seedOrder(8));
    while (!state.matches.some((match) => match.id === "L1-1" && match.status === "ready") || !state.matches.some((match) => match.id === "L1-2" && match.status === "ready")) {
      const match = state.matches.find((item) => item.bracket === "winners" && item.status === "ready");
      if (!match) throw new Error("Expected both first-round One-loss matches to become playable");
      state = recordDoubleEliminationResult(state, match.id, 0) as typeof state;
    }

    const firstRound = state.matches.filter((match) => match.id === "L1-1" || match.id === "L1-2");
    const firstEliminated = firstRound[0].slots[1];
    state = recordDoubleEliminationResult(state, firstRound[0].id, 0) as typeof state;
    expect(doubleEliminationStandings(state).find((row) => row.player === firstEliminated)?.place).toBe(7);
    const secondEliminated = firstRound[1].slots[1];
    state = recordDoubleEliminationResult(state, firstRound[1].id, 0) as typeof state;
    expect([firstEliminated, secondEliminated].map((player) => doubleEliminationStandings(state).find((row) => row.player === player)?.place)).toEqual([7, 7]);

    while (!state.matches.some((match) => match.id === "L2-1" && match.status === "ready")) {
      const match = state.matches.find((item) => item.status === "ready");
      if (!match) throw new Error("Expected a second-round One-loss match to become playable");
      state = recordDoubleEliminationResult(state, match.id, 0) as typeof state;
    }
    const nextEliminated = state.matches.find((match) => match.id === "L2-1")!.slots[1];
    state = recordDoubleEliminationResult(state, "L2-1", 0) as typeof state;
    expect(doubleEliminationStandings(state).find((row) => row.player === nextEliminated)?.place).toBe(5);

    while (state.matches.some((match) => match.status === "ready")) {
      const match = state.matches.find((item) => item.status === "ready")!;
      state = recordDoubleEliminationResult(state, match.id, 0) as typeof state;
    }
    expect(doubleEliminationStandings(state).map((row) => row.place).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 5, 7, 7]);
  });

  it("counts only playable matches when placing a partly played six-player One-loss round with byes", () => {
    let state = buildDoubleElimination(seedOrder(6));
    while (!state.matches.some((match) => match.id === "L2-1" && match.status === "ready") || !state.matches.some((match) => match.id === "L2-2" && match.status === "ready")) {
      const match = state.matches.find((item) => item.bracket === "winners" && item.status === "ready");
      if (!match) throw new Error("Expected both playable lower-round matches after the byes");
      state = recordDoubleEliminationResult(state, match.id, 0) as typeof state;
    }
    expect(state.matches.filter((match) => match.bracket === "losers" && match.round === 1).every((match) => match.status === "bye")).toBe(true);
    const first = state.matches.find((match) => match.id === "L2-1")!;
    const firstEliminated = first.slots[1];
    state = recordDoubleEliminationResult(state, first.id, 0) as typeof state;
    expect(doubleEliminationStandings(state).find((row) => row.player === firstEliminated)?.place).toBe(5);
    const second = state.matches.find((match) => match.id === "L2-2")!;
    const secondEliminated = second.slots[1];
    state = recordDoubleEliminationResult(state, second.id, 0) as typeof state;
    expect([firstEliminated, secondEliminated].map((player) => doubleEliminationStandings(state).find((row) => row.player === player)?.place)).toEqual([5, 5]);
  });

  it.each([3, 5, 6, 8, 12, 16])("returns every player's finished place for %i players", (n) => {
    let state = buildDoubleElimination(seedOrder(n));
    while (state.matches.some((match) => match.status === "ready")) {
      const match = state.matches.find((item) => item.status === "ready")!;
      state = recordDoubleEliminationResult(state, match.id, 0) as typeof state;
    }
    const standings = doubleEliminationStandings(state);
    expect(standings.filter((row) => row.place === 1)).toHaveLength(1);
    expect(standings).toHaveLength(n);
    expect(standings.every((row) => row.place >= 1 && row.place <= n)).toBe(true);
  });

  it.each([4, 6, 8])("does not skip a One-loss semi that already has a result for %i players", (n) => {
    const seed = seedOrder(n);
    let state = buildDoubleElimination(seed);
    while (state.matches.some((match) => match.bracket !== "final" && match.bracket !== "reset" && match.status === "ready")) {
      const match = state.matches.find((item) => item.bracket !== "final" && item.bracket !== "reset" && item.status === "ready")!;
      state = recordDoubleEliminationResult(state, match.id, 0);
    }
    const semi = state.matches.find((match) => isOneLossSemi(state, match))!;
    expect(semi.status).toBe("done");
    const replayed = replayDoubleElimination(seed, state.results, [], false, false, true);
    expect(replayed.oneLossSemiSkipped).toBe(false);
    expect(replayed.matches.find((match) => match.id === semi.id)?.status).toBe("done");
    expect(replayed.matches.find((match) => match.id === "F")?.status).not.toBe("skipped");
  });

  it("ignores a One-loss-semi skip when a two-player bracket has no One-loss semi", () => {
    const state = replayDoubleElimination([0, 1], [], [], false, false, true);
    expect(state.oneLossSemiSkipped).toBe(false);
    expect(state.matches.some((match) => isOneLossSemi(state, match))).toBe(false);
  });
});

describe("moves swap entry arrows, never the fork (#427)", () => {
  /** Small seeded PRNG so a failing sequence can be reproduced. */
  const prng = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const winnerArrows = (sources: DoubleEliminationSource[]): string[] => sources.filter((source) => source.take === "winner").map((source) => `${source.sourceMatchId}>${source.matchId}:${source.side}`).sort();
  const slotsOf = (state: DoubleEliminationState) => state.matches.map((match) => [match.id, match.slots, match.status]);
  const seat = (state: DoubleEliminationState, id: string): DoubleEliminationMatch => state.matches.find((match) => match.id === id)!;

  it.each([3, 5, 8, 13, 16, 19, 20, 21])("keeps every winner arrow equal to the skeleton's over random allowed moves and results (%i players)", (n) => {
    const fork = winnerArrows(buildDoubleElimination(seedOrder(n)).sources);
    let totalMoves = 0;
    for (const runSeed of [1, 2, 3]) {
      const random = prng(n * 100 + runSeed);
      const pick = <T,>(items: T[]): T => items[Math.floor(random() * items.length)];
      let state = buildDoubleElimination(seedOrder(n));
      let moves = 0;
      for (let step = 0; step < 80; step++) {
        const roll = random();
        const allowed = (from: { matchId: string; side: DoubleEliminationSide }) => doubleEliminationMoveTargets(state, from);
        const froms = doubleEliminationMovableSpots(state).filter((from) => allowed(from).length > 0);
        // Step 0 always moves when it can, so even small fields exercise a move.
        if ((step === 0 || roll < 0.45) && froms.length) {
          const from = pick(froms);
          const to = pick(allowed(from));
          state = recordDoubleEliminationMove(state, from.matchId, from.side, to.matchId, to.side);
          moves++; totalMoves++;
          expect(state.moves, `seed ${runSeed} step ${step}: the move applied`).toHaveLength(moves);
        } else if (roll < 0.9 || !state.results.length) {
          const ready = state.matches.filter((match) => match.status === "ready" && match.bracket !== "luckyLoser");
          if (!ready.length) break;
          state = recordDoubleEliminationResult(state, pick(ready).id, random() < 0.5 ? 0 : 1);
        } else {
          // Undo the latest result: moves outlive it (#427 § 4).
          const latest = [...state.results].sort((a, b) => b.seq - a.seq)[0];
          state = clearDoubleEliminationResult(state, latest.matchId);
          moves = state.moves?.length ?? 0;
        }
        expect(winnerArrows(state.sources), `seed ${runSeed} step ${step}`).toEqual(fork);
        const replayed = replayDoubleElimination(seedOrder(n), state.results, state.moves ?? []);
        expect(slotsOf(replayed), `seed ${runSeed} step ${step}: replay agrees`).toEqual(slotsOf(state));
      }
    }
    expect(totalMoves).toBeGreaterThanOrEqual(n < 5 ? 3 : 6);
  });

  it.each([20, 21])("the lab repro (%i players): moving the L3-4 s1 player, who came through the L2-8 bye box, into L2-1 s1 leaves the fork alone", (n) => {
    let state = buildDoubleElimination(seedOrder(n));
    const fork = winnerArrows(state.sources);
    state = recordDoubleEliminationResult(state, "W1-14", 0);
    state = recordDoubleEliminationResult(state, "W2-7", 0);
    const player = seat(state, "L3-4").slots[1];
    expect(typeof player).toBe("number");
    expect(seat(state, "L2-8").slots).toEqual(["bye", player]);
    expect(doubleEliminationEntryArrow(state.matches, state.sources, "L3-4", 1)).toEqual({ kind: "drop", sourceMatchId: "W2-7" });
    expect(doubleEliminationMoveTargets(state, { matchId: "L3-4", side: 1 })).toContainEqual({ matchId: "L2-1", side: 1 });
    const dropToL21 = state.sources.find((source) => source.matchId === "L2-1" && source.side === 1)!;
    const moved = recordDoubleEliminationMove(state, "L3-4", 1, "L2-1", 1);
    expect(winnerArrows(moved.sources)).toEqual(fork);
    expect(moved.sources.find((source) => source.sourceMatchId === "L2-8" && source.take === "winner")).toEqual({ matchId: "L3-4", side: 1, sourceMatchId: "L2-8", take: "winner" });
    // The two drop-down arrows swapped: W2-7's loser now goes to L2-1 s1, and L2-1 s1's old drop-down to the L2-8 bye box.
    expect(moved.sources.find((source) => source.sourceMatchId === "W2-7" && source.take === "loser")).toMatchObject({ matchId: "L2-1", side: 1 });
    expect(moved.sources.find((source) => source.sourceMatchId === dropToL21.sourceMatchId && source.take === "loser")).toMatchObject({ matchId: "L2-8", side: 1 });
    expect(seat(moved, "L2-1").slots[1]).toBe(player);
    expect(seat(moved, "L2-8").slots).toEqual(["bye", null]);
    expect(seat(moved, "L2-8").status).toBe("waiting");
    expect(seat(moved, "L3-4").slots[1]).toBeNull();
    // When that drop-down's match is played, its loser goes through the bye box to L3-4 s1.
    const feeder = dropToL21.sourceMatchId;
    let played: DoubleEliminationState = moved;
    for (const source of moved.sources.filter((item) => item.matchId === feeder)) {
      if (seat(played, source.sourceMatchId).status === "ready") played = recordDoubleEliminationResult(played, source.sourceMatchId, 0);
    }
    expect(seat(played, feeder).status).toBe("ready");
    played = recordDoubleEliminationResult(played, feeder, 0);
    expect(seat(played, "L3-4").slots[1]).toBe(seat(played, feeder).slots[1]);
    expect(seat(played, "L2-1").slots[1]).toBe(player);
    expect(winnerArrows(played.sources)).toEqual(fork);
  });

  it("§ 4: swap Ali and Bob, undo Ali's result, re-enter it: the new loser takes Ali's swapped seat and Bob is untouched", () => {
    let state = buildDoubleElimination(seedOrder(8));
    state = recordDoubleEliminationResult(state, "W1-3", 0); // Ali: W1-3's loser, to L1-2 s0
    state = recordDoubleEliminationResult(state, "W1-2", 0); // Bob: W1-2's loser, to L1-1 s1
    const ali = seat(state, "W1-3").slots[1] as number;
    const bob = seat(state, "W1-2").slots[1] as number;
    expect(seat(state, "L1-2").slots[0]).toBe(ali);
    expect(seat(state, "L1-1").slots[1]).toBe(bob);
    state = recordDoubleEliminationMove(state, "L1-2", 0, "L1-1", 1);
    expect(seat(state, "L1-1").slots[1]).toBe(ali);
    expect(seat(state, "L1-2").slots[0]).toBe(bob);
    state = clearDoubleEliminationResult(state, "W1-3");
    expect(state.moves).toHaveLength(1);
    expect(seat(state, "L1-1").slots[1]).toBeNull();
    expect(seat(state, "L1-2").slots[0]).toBe(bob);
    expect(state.sources.find((source) => source.sourceMatchId === "W1-3" && source.take === "loser")).toMatchObject({ matchId: "L1-1", side: 1 });
    // Re-entered the other way round: the other W1-3 player loses this time.
    state = recordDoubleEliminationResult(state, "W1-3", 1);
    const newLoser = seat(state, "W1-3").slots[0] as number;
    expect(newLoser).not.toBe(ali);
    expect(seat(state, "L1-1").slots[1]).toBe(newLoser);
    expect(seat(state, "L1-2").slots[0]).toBe(bob);
  });

  it("3 players: a drawn W1 player can swap with the W2 bye advancer", () => {
    const state = buildDoubleElimination(seedOrder(3));
    expect(canMakeDoubleEliminationMove(state, { matchId: "W1-2", side: 0 }, { matchId: "W2-1", side: 0 })).toBe(true);
  });

  it("a stored move replays while both seats are newcomer spots with no result, even with a seat empty; otherwise it is skipped", () => {
    let state = buildDoubleElimination(seedOrder(8));
    for (const id of ["W1-1", "W1-2", "W1-3", "W1-4"]) state = recordDoubleEliminationResult(state, id, 0);
    // L1-1 s0 swaps into the empty L2-1 s1 (W2-2's drop-down, unplayed).
    const moved = recordDoubleEliminationMove(state, "L1-1", 0, "L2-1", 1);
    const move = moved.moves[0];
    // Undo the result that fed L1-1 s0: both seats are empty now, and the move still applies.
    const undone = clearDoubleEliminationResult(moved, "W1-1");
    expect(undone.moves).toEqual([move]);
    expect(undone.sources.find((source) => source.sourceMatchId === "W1-1" && source.take === "loser")).toMatchObject({ matchId: "L2-1", side: 1 });
    // A stored move into a seat that waits for a losers-match winner is skipped silently.
    const skipped = replayDoubleElimination(seedOrder(8), state.results, [{ matchAId: "L1-1", sideA: 0, matchBId: "L2-1", sideB: 0, seq: 99 }]);
    expect(skipped.moves).toEqual([]);
    expect(winnerArrows(skipped.sources)).toEqual(winnerArrows(state.sources));
    // A stored move into a box that already had a result at that point is skipped.
    const played = recordDoubleEliminationResult(state, "L1-2", 0);
    expect(replayDoubleElimination(seedOrder(8), played.results, [{ matchAId: "L1-1", sideA: 0, matchBId: "L1-2", sideB: 0, seq: 99 }]).moves).toEqual([]);
  });
});
