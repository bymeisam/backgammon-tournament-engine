import { describe, expect, it } from "vitest";
import { buildDoubleElimination, canUndoDoubleEliminationResult, clearDoubleEliminationResult, isDoubleEliminationNewcomerSpot, replayDoubleElimination, recordDoubleEliminationMove, recordDoubleEliminationResult, doubleEliminationMoveAllowed, type DoubleEliminationMatch, type DoubleEliminationSide, type DoubleEliminationState } from "./doubleElimination.engine";
import { canMakeDoubleEliminationMove, canPickForDoubleEliminationMove, losersWindow, doubleEliminationMovableSpots, doubleEliminationMoveTargets, type MoveSlot } from "./moveRules";

const SIZES = [7, 8, 10, 13, 16];

function fresh(n: number): DoubleEliminationState {
  return buildDoubleElimination(Array.from({ length: n }, (_, i) => i));
}

/** Every playable match in this bracket round won by side 0. */
function playRound(state: DoubleEliminationState, bracket: DoubleEliminationMatch["bracket"], round: number): DoubleEliminationState {
  let next = state;
  for (const match of next.matches.filter((m) => m.bracket === bracket && m.round === round && m.status === "ready")) next = recordDoubleEliminationResult(next, match.id, 0);
  return next;
}

const afterRoundOne = (n: number): DoubleEliminationState => playRound(fresh(n), "winners", 1);
const places = (state: DoubleEliminationState): MoveSlot[] => state.matches.flatMap((match) => ([0, 1] as const).map((side) => ({ matchId: match.id, side })));
const matchOf = (state: DoubleEliminationState, id: string): DoubleEliminationMatch => state.matches.find((match) => match.id === id)!;
const occupant = (state: DoubleEliminationState, place: MoveSlot) => matchOf(state, place.matchId).slots[place.side];

/** Losers places held by a player who reached them through a losers bye (fed by "Winner of" a bye match). */
function byeThroughPlaces(state: DoubleEliminationState): MoveSlot[] {
  return places(state).filter((place) => {
    const match = matchOf(state, place.matchId);
    if (match.bracket !== "losers" || typeof match.slots[place.side] !== "number") return false;
    const source = state.sources.find((s) => s.matchId === place.matchId && s.side === place.side);
    const prior = source && matchOf(state, source.sourceMatchId);
    return Boolean(source?.take === "winner" && prior?.bracket === "losers" && prior.slots.includes("bye"));
  });
}

describe("moveRules: losers (#424)", () => {
  it.each(SIZES)("after round one with %i players, every losers newcomer can be picked, including those who came through a bye", (n) => {
    const state = afterRoundOne(n);
    const newcomers = places(state).filter((place) => {
      const match = matchOf(state, place.matchId);
      return match.bracket === "losers" && !match.slots.includes("bye") && ["ready", "waiting"].includes(match.status) && typeof match.slots[place.side] === "number";
    });
    expect(newcomers.length).toBeGreaterThan(0);
    for (const place of newcomers) expect(canPickForDoubleEliminationMove(state, place.matchId, place.side), `${place.matchId}:${place.side}`).toBe(true);
    for (const place of byeThroughPlaces(state)) expect(canPickForDoubleEliminationMove(state, place.matchId, place.side), `${place.matchId}:${place.side}`).toBe(true);
  });

  it("13 players after round one: the three players who came through a losers bye can be picked (the #418 bug)", () => {
    const state = afterRoundOne(13);
    const through = byeThroughPlaces(state);
    expect(through).toHaveLength(3);
    for (const place of through) {
      expect(canPickForDoubleEliminationMove(state, place.matchId, place.side)).toBe(true);
      // And each one has somewhere to go.
      expect(places(state).some((to) => canMakeDoubleEliminationMove(state, place, to))).toBe(true);
    }
  });

  it("losersWindow (deprecated, no longer used by the move rule) still reports the first two drawn columns still open", () => {
    expect(losersWindow(afterRoundOne(8))).toEqual([1, 2]);
    expect(losersWindow(afterRoundOne(13))).toEqual([1, 2]);
    expect(losersWindow(afterRoundOne(10))).toEqual([2, 3]);
  });

  it.each([8, 16])("no column limit (%i players): column 2 newcomers target column 1 and later drop-down seats; a played column and losers-winner seats never", (n) => {
    let state = afterRoundOne(n);
    state = playRound(state, "winners", 2);
    const dropIn = places(state).find((place) => matchOf(state, place.matchId).bracket === "losers" && matchOf(state, place.matchId).round === 2 && typeof occupant(state, place) === "number")!;
    // Column 3 seats wait for losers-match winners: never targets.
    for (const to of places(state).filter((place) => matchOf(state, place.matchId).bracket === "losers" && matchOf(state, place.matchId).round === 3)) expect(canMakeDoubleEliminationMove(state, dropIn, to)).toBe(false);
    expect(doubleEliminationMoveTargets(state, dropIn).some((to) => matchOf(state, to.matchId).round === 1)).toBe(true);
    // Column 4's seat waiting for a winners round-three loser is a target now (the old window stopped at column 2).
    expect(doubleEliminationMoveTargets(state, dropIn).some((to) => matchOf(state, to.matchId).round === 4)).toBe(true);

    state = playRound(state, "losers", 1);
    const newcomers = doubleEliminationMovableSpots(state).filter((place) => matchOf(state, place.matchId).bracket === "losers" && matchOf(state, place.matchId).round === 2);
    expect(newcomers.length).toBe(state.matches.filter((m) => m.bracket === "winners" && m.round === 2).length);
    for (const from of newcomers) {
      expect(doubleEliminationMoveTargets(state, from).length).toBeGreaterThan(0);
      for (const to of places(state).filter((place) => matchOf(state, place.matchId).bracket === "losers" && matchOf(state, place.matchId).round === 1)) expect(canMakeDoubleEliminationMove(state, from, to)).toBe(false);
    }
  });

  it.each(SIZES)("a losers winner (%i players) can't be picked or targeted", (n) => {
    let state = afterRoundOne(n);
    const first = state.matches.find((match) => match.bracket === "losers" && match.status === "ready");
    if (!first) {
      // 10 players: no losers match is playable before round two; play it first.
      state = playRound(state, "winners", 2);
    }
    const playable = state.matches.find((match) => match.bracket === "losers" && match.status === "ready")!;
    state = recordDoubleEliminationResult(state, playable.id, 0);
    const winner = playable.slots[0] as number;
    const held = places(state).find((place) => matchOf(state, place.matchId).bracket === "losers" && matchOf(state, place.matchId).status !== "done" && occupant(state, place) === winner)!;
    expect(held).toBeDefined();
    expect(canPickForDoubleEliminationMove(state, held.matchId, held.side)).toBe(false);
    for (const from of places(state).filter((place) => canPickForDoubleEliminationMove(state, place.matchId, place.side))) expect(canMakeDoubleEliminationMove(state, from, held)).toBe(false);
  });

  it("a second and third move in one losers Edit session still work (13 players)", () => {
    let state = afterRoundOne(13);
    for (let move = 1; move <= 3; move++) {
      const from = places(state).find((place) => matchOf(state, place.matchId).bracket === "losers" && canPickForDoubleEliminationMove(state, place.matchId, place.side) && places(state).some((to) => canMakeDoubleEliminationMove(state, place, to)))!;
      expect(from, `move ${move}`).toBeDefined();
      const to = places(state).find((place) => canMakeDoubleEliminationMove(state, from, place))!;
      const player = occupant(state, from) as number;
      state = recordDoubleEliminationMove(state, from.matchId, from.side, to.matchId, to.side);
      // The moved newcomer is still a newcomer in their new place.
      expect(canPickForDoubleEliminationMove(state, to.matchId, to.side), `move ${move}`).toBe(occupant(state, to) === player);
    }
    expect(state.moves).toHaveLength(3);
  });
});

describe("moveRules: winners (#424)", () => {
  /** 13 players with one real round-one match played: byes advanced, one R1 winner in round two. */
  function partway() {
    const start = fresh(13);
    const played = start.matches.find((match) => match.bracket === "winners" && match.round === 1 && match.status === "ready")!;
    const state = recordDoubleEliminationResult(start, played.id, 0);
    const winner = played.slots[0] as number;
    const winnerPlace = places(state).find((place) => matchOf(state, place.matchId).round === 2 && matchOf(state, place.matchId).bracket === "winners" && occupant(state, place) === winner)!;
    const byeOrigin = state.matches.find((match) => match.bracket === "winners" && match.round === 1 && match.status === "bye")!;
    const byeSide = byeOrigin.slots.findIndex((slot) => typeof slot === "number") as DoubleEliminationSide;
    const byePlayer = byeOrigin.slots[byeSide] as number;
    const byeR2 = places(state).find((place) => matchOf(state, place.matchId).round === 2 && matchOf(state, place.matchId).bracket === "winners" && occupant(state, place) === byePlayer)!;
    const unplayed = state.matches.find((match) => match.bracket === "winners" && match.round === 1 && match.status === "ready")!;
    return { state, winnerPlace, byeOrigin: { matchId: byeOrigin.id, side: byeSide }, byeR2, unplayed: { matchId: unplayed.id, side: 0 as DoubleEliminationSide } };
  }

  it("an unplayed round-one player and a bye-advanced round-two player can be picked and move within rounds 1–2", () => {
    const { state, byeOrigin, byeR2, unplayed } = partway();
    expect(canPickForDoubleEliminationMove(state, unplayed.matchId, unplayed.side)).toBe(true);
    expect(canPickForDoubleEliminationMove(state, byeOrigin.matchId, byeOrigin.side)).toBe(true);
    expect(canPickForDoubleEliminationMove(state, byeR2.matchId, byeR2.side)).toBe(true);
    // Edit draw swaps the bye player's round-one place with an unplayed player's.
    expect(canMakeDoubleEliminationMove(state, unplayed, byeOrigin)).toBe(true);
    expect(canMakeDoubleEliminationMove(state, byeOrigin, unplayed)).toBe(true);
    // Round two: two bye-advanced players can swap places.
    const otherByeR2 = places(state).find((place) => place.matchId !== byeR2.matchId && matchOf(state, place.matchId).bracket === "winners" && matchOf(state, place.matchId).round === 2 && canPickForDoubleEliminationMove(state, place.matchId, place.side))!;
    expect(canMakeDoubleEliminationMove(state, byeR2, otherByeR2)).toBe(true);
  });

  it("a round-one winner sitting in round two can't be picked or targeted", () => {
    const { state, winnerPlace, byeOrigin, byeR2, unplayed } = partway();
    expect(canPickForDoubleEliminationMove(state, winnerPlace.matchId, winnerPlace.side)).toBe(false);
    for (const from of [byeOrigin, byeR2, unplayed]) expect(canMakeDoubleEliminationMove(state, from, winnerPlace)).toBe(false);
  });

  it.each(SIZES)("after round one with %i players, no played round-one match or its players can be picked", (n) => {
    const state = afterRoundOne(n);
    for (const match of state.matches.filter((m) => m.bracket === "winners" && m.round <= 2)) {
      for (const side of [0, 1] as const) {
        const player = match.slots[side];
        if (typeof player === "number" && state.results.some((result) => result.players.includes(player))) expect(canPickForDoubleEliminationMove(state, match.id, side)).toBe(false);
      }
    }
  });
});

describe("moveRules: both brackets (#424)", () => {
  it.each(SIZES)("canPickForDoubleEliminationMove and canMakeDoubleEliminationMove are doubleEliminationMovableSpots and doubleEliminationMoveTargets, and the engine accepts every target (%i players after round one)", (n) => {
    const state = afterRoundOne(n);
    const visible = places(state).filter((place) => !matchOf(state, place.matchId).slots.includes("bye"));
    for (const from of visible) {
      expect(canPickForDoubleEliminationMove(state, from.matchId, from.side)).toBe(doubleEliminationMovableSpots(state).some((spot) => spot.matchId === from.matchId && spot.side === from.side));
      const targets = doubleEliminationMoveTargets(state, from);
      for (const to of visible) expect(canMakeDoubleEliminationMove(state, from, to)).toBe(targets.some((spot) => spot.matchId === to.matchId && spot.side === to.side));
      for (const to of targets) expect(doubleEliminationMoveAllowed(state, from.matchId, from.side, to.matchId, to.side)).toBe(true);
    }
  });

  it.each(SIZES)("a match with a result is never picked or targeted (%i players after round one)", (n) => {
    const state = afterRoundOne(n);
    const done = new Set(state.results.map((result) => result.matchId));
    for (const place of places(state).filter((p) => done.has(p.matchId))) {
      expect(canPickForDoubleEliminationMove(state, place.matchId, place.side)).toBe(false);
      for (const from of places(state)) expect(canMakeDoubleEliminationMove(state, from, place)).toBe(false);
    }
  });
});

describe("moveRules: the #427 rule", () => {
  const spot = (matchId: string, side: DoubleEliminationSide): MoveSlot => ({ matchId, side });
  const hasSpot = (list: MoveSlot[], place: MoveSlot): boolean => list.some((item) => item.matchId === place.matchId && item.side === place.side);

  it.each([...SIZES, 19, 20, 21])("movable spots are exactly the visible newcomer spots that hold a player, in a box with no result (%i players)", (n) => {
    for (const state of [fresh(n), afterRoundOne(n), playRound(afterRoundOne(n), "winners", 2)]) {
      const expected = places(state).filter((place) => {
        const match = matchOf(state, place.matchId);
        return (match.bracket === "winners" || match.bracket === "losers") && ["ready", "waiting"].includes(match.status) && !match.slots.includes("bye") &&
          !state.results.some((result) => result.matchId === match.id) && typeof match.slots[place.side] === "number" && isDoubleEliminationNewcomerSpot(state, place.matchId, place.side);
      });
      expect(doubleEliminationMovableSpots(state)).toEqual(expected);
    }
  });

  it("winners: W1 seats in real matches and W2 bye advancers can be picked, with no column limit, and every target is a swap", () => {
    const state = fresh(13);
    const picks = doubleEliminationMovableSpots(state);
    const w2 = picks.filter((place) => matchOf(state, place.matchId).bracket === "winners" && matchOf(state, place.matchId).round === 2);
    const byeBoxes = state.matches.filter((match) => match.bracket === "winners" && match.round === 1 && match.status === "bye");
    expect(w2).toHaveLength(byeBoxes.length);
    for (const from of picks.filter((place) => matchOf(state, place.matchId).bracket === "winners")) {
      for (const to of doubleEliminationMoveTargets(state, from)) expect(typeof occupant(state, to)).toBe("number");
    }
  });

  it("winners: an empty W2 seat (waiting for a real match's winner) is never a target", () => {
    const state = fresh(13);
    const empty = places(state).filter((place) => matchOf(state, place.matchId).bracket === "winners" && matchOf(state, place.matchId).round === 2 && occupant(state, place) === null);
    expect(empty.length).toBeGreaterThan(0);
    for (const from of doubleEliminationMovableSpots(state)) for (const to of empty) expect(hasSpot(doubleEliminationMoveTargets(state, from), to)).toBe(false);
  });

  it("winners: a drawn W1 player swaps with a W2 bye advancer; the draw changes, the winners tree doesn't", () => {
    const state = fresh(6);
    // 6 players: W1-1 = [0, bye] sends player 0 to W2-1 s0; W1-2 = [3, 4] is a real match.
    expect(matchOf(state, "W1-1").slots).toEqual([0, "bye"]);
    expect(matchOf(state, "W2-1").slots[0]).toBe(0);
    expect(canMakeDoubleEliminationMove(state, spot("W1-2", 0), spot("W2-1", 0))).toBe(true);
    const moved = recordDoubleEliminationMove(state, "W1-2", 0, "W2-1", 0);
    expect(matchOf(moved, "W1-1").slots).toEqual([3, "bye"]);
    expect(matchOf(moved, "W2-1").slots[0]).toBe(3);
    expect(matchOf(moved, "W1-2").slots).toEqual([0, 4]);
    expect(moved.sources).toEqual(state.sources);
  });

  it("losers: a seat waiting for a losers-match winner is never a target", () => {
    const state = afterRoundOne(8);
    // L2-1 s0 waits for L1-1's winner.
    expect(occupant(state, spot("L2-1", 0))).toBeNull();
    expect(isDoubleEliminationNewcomerSpot(state, "L2-1", 0)).toBe(false);
    for (const from of doubleEliminationMovableSpots(state)) expect(hasSpot(doubleEliminationMoveTargets(state, from), spot("L2-1", 0))).toBe(false);
  });

  it("losers: an empty seat fed by an unplayed drop-down is a target; the move swaps the two drop-down arrows", () => {
    const state = afterRoundOne(8);
    const player = occupant(state, spot("L1-1", 0));
    // L2-1 s1 waits for W2-2's loser.
    expect(occupant(state, spot("L2-1", 1))).toBeNull();
    expect(canMakeDoubleEliminationMove(state, spot("L1-1", 0), spot("L2-1", 1))).toBe(true);
    let moved: DoubleEliminationState = recordDoubleEliminationMove(state, "L1-1", 0, "L2-1", 1);
    expect(occupant(moved, spot("L2-1", 1))).toBe(player);
    expect(occupant(moved, spot("L1-1", 0))).toBeNull();
    expect(moved.sources.find((source) => source.sourceMatchId === "W1-1" && source.take === "loser")).toMatchObject({ matchId: "L2-1", side: 1 });
    expect(moved.sources.find((source) => source.sourceMatchId === "W2-2" && source.take === "loser")).toMatchObject({ matchId: "L1-1", side: 0 });
    moved = recordDoubleEliminationResult(moved, "W2-2", 0);
    expect(occupant(moved, spot("L1-1", 0))).toBe(matchOf(moved, "W2-2").slots[1]);
  });

  it("losers: a newcomer far ahead can be picked and targets open newcomer spots in any column, near or far", () => {
    let state = afterRoundOne(16);
    state = playRound(state, "winners", 2);
    state = playRound(state, "winners", 3);
    const far = doubleEliminationMovableSpots(state).filter((place) => matchOf(state, place.matchId).bracket === "losers" && matchOf(state, place.matchId).round === 4);
    expect(far.length).toBeGreaterThan(1);
    for (const from of far) {
      expect(canPickForDoubleEliminationMove(state, from.matchId, from.side)).toBe(true);
      const rounds = new Set(doubleEliminationMoveTargets(state, from).map((to) => matchOf(state, to.matchId).round));
      expect(rounds.has(1)).toBe(true);
      expect(rounds.has(4)).toBe(true);
      expect(rounds.has(6)).toBe(true);
      for (const to of doubleEliminationMoveTargets(state, from)) expect(isDoubleEliminationNewcomerSpot(state, to.matchId, to.side)).toBe(true);
    }
  });

  it("targets stay in the picked player's bracket, never include the picked seat's own box, a bye seat or a box with a result", () => {
    let state = afterRoundOne(13);
    const ready = state.matches.find((match) => match.bracket === "losers" && match.status === "ready")!;
    state = recordDoubleEliminationResult(state, ready.id, 0);
    for (const from of doubleEliminationMovableSpots(state)) {
      const bracket = matchOf(state, from.matchId).bracket;
      for (const to of doubleEliminationMoveTargets(state, from)) {
        const match = matchOf(state, to.matchId);
        expect(match.bracket).toBe(bracket);
        expect(to.matchId).not.toBe(from.matchId);
        expect(match.slots.includes("bye")).toBe(false);
        expect(state.results.some((result) => result.matchId === match.id)).toBe(false);
      }
    }
  });

  it("a seat that can't be picked has no targets", () => {
    const state = afterRoundOne(8);
    expect(canPickForDoubleEliminationMove(state, "L2-1", 1)).toBe(false); // empty
    expect(doubleEliminationMoveTargets(state, spot("L2-1", 1))).toEqual([]);
    expect(doubleEliminationMoveTargets(state, spot("W2-1", 0))).toEqual([]); // a round-one winner
  });
});

describe("moveRules: the 2026-12-14 club night (no losers column limit, 0.2.0)", () => {
  // 25 players, indices only. One slow L4 match (L4-3) kept the old two-column
  // window at [4, 5], so the player who had just dropped to L6-1 seat 1 could
  // not move into the empty L6-2 seat 1 (waiting for W4-1's loser).
  const SEED_ORDER = [3, 22, 9, 1, 21, 13, 5, 6, 15, 4, 14, 20, 16, 18, 0, 2, 11, 7, 10, 24, 19, 8, 17, 23, 12];
  type Event = [number, string, DoubleEliminationSide] | [number, string, DoubleEliminationSide, string, DoubleEliminationSide];
  const EVENTS: Event[] = [
    [1, "W1-5", 0, "W1-1", 0], [2, "W1-5", 0, "W1-2", 1], [3, "W1-12", 0, "W1-3", 0], [4, "W1-11", 0, "W1-3", 1], [5, "W1-12", 0, "W1-4", 0], [6, "W1-10", 1, "W1-4", 1], [7, "W1-13", 0, "W1-6", 0], [8, "W1-14", 1, "W1-6", 1], [9, "W1-11", 0, "W1-8", 0], [10, "W1-15", 0, "W1-8", 1], [11, "W1-12", 0, "W1-10", 0], [12, "W1-13", 0, "W1-10", 1], [13, "W1-14", 0, "W1-12", 0], [14, "W1-15", 0, "W1-12", 1], [15, "W1-7", 0, "W1-14", 0], [16, "W1-9", 0, "W1-14", 1], [17, "W1-13", 0, "W1-16", 0], [18, "W1-9", 0, "W1-16", 1], [19, "W1-9", 0, "W1-5", 0], [20, "W1-9", 0, "W1-7", 0], [21, "W1-13", 0, "W1-9", 0], [22, "W1-15", 0, "W1-11", 0], [23, "W1-15", 0, "W1-13", 0],
    [24, "W1-6", 0], [25, "W1-8", 1], [26, "W1-4", 1], [27, "W1-10", 0], [28, "W1-12", 0], [29, "W1-14", 1], [30, "W1-3", 1], [31, "W1-2", 1], [32, "W1-16", 0], [33, "W2-6", 1], [34, "W2-1", 0], [35, "W2-3", 1], [36, "W2-4", 0], [37, "W2-5", 1], [38, "W2-7", 0], [39, "W2-2", 1], [40, "W2-8", 1], [41, "W3-4", 0], [42, "W3-3", 0], [43, "W3-2", 0], [44, "W3-1", 1],
    [45, "L2-4", 0, "L1-2", 0], [46, "L2-3", 0, "L1-2", 1], [47, "L2-4", 0, "L2-2", 1], [48, "L2-6", 0, "L2-1", 0], [49, "L2-5", 0, "L2-1", 1], [50, "L2-7", 0, "L2-3", 1], [51, "L2-8", 0, "L2-4", 0], [52, "L2-4", 1, "L2-6", 0], [53, "L2-7", 0, "L2-5", 0], [54, "L2-8", 0, "L2-5", 1], [55, "L2-8", 0, "L2-6", 1], [56, "L2-8", 1, "L2-7", 0], [57, "L2-8", 0, "L2-7", 1],
    [58, "L1-2", 0], [59, "L2-2", 0], [60, "L2-1", 1], [61, "L3-1", 1], [62, "L4-1", 0], [63, "L2-3", 0], [64, "L2-4", 0], [65, "L2-5", 1], [66, "L2-6", 1], [67, "L2-7", 0], [68, "L2-8", 0], [69, "L3-4", 0], [70, "L3-2", 1],
    [71, "L4-2", 1, "L4-4", 1], [72, "L4-4", 1, "L4-3", 1],
    [73, "L3-3", 0], [74, "L4-2", 0], [75, "L4-4", 1], [76, "W4-2", 0],
  ];
  const FROM = { matchId: "L6-1", side: 1 } as const;
  const TO = { matchId: "L6-2", side: 1 } as const;

  function afterSeq76(): DoubleEliminationState {
    let state: DoubleEliminationState = { ...buildDoubleElimination(SEED_ORDER), luckyLoserPick: [10, 2] };
    for (const event of EVENTS) {
      state = event.length === 5 ? recordDoubleEliminationMove(state, event[1], event[2], event[3], event[4]) : recordDoubleEliminationResult(state, event[1], event[2]);
      expect(Math.max(...state.results.map((r) => r.seq), ...(state.moves ?? []).map((m) => m.seq)), `seq ${event[0]}`).toBe(event[0]);
    }
    return state;
  }

  it("after seq 76, the player at L6-1 seat 1 can move into the empty L6-2 seat 1 while L4-3 is still unplayed", () => {
    const state = afterSeq76();
    expect(occupant(state, FROM)).toBe(20);
    expect(occupant(state, TO)).toBeNull();
    expect(matchOf(state, "L4-3").status).toBe("ready");
    expect(losersWindow(state)).toEqual([4, 5]);
    expect(doubleEliminationMoveTargets(state, FROM)).toContainEqual(TO);
    expect(canMakeDoubleEliminationMove(state, FROM, TO)).toBe(true);
    expect(doubleEliminationMoveAllowed(state, FROM.matchId, FROM.side, TO.matchId, TO.side)).toBe(true);

    const moved = recordDoubleEliminationMove(state, FROM.matchId, FROM.side, TO.matchId, TO.side);
    expect(occupant(moved, TO)).toBe(20);
    expect(occupant(moved, FROM)).toBeNull();
    // The arrows swapped: W4-2's loser now lands in L6-2 seat 1, W4-1's in L6-1 seat 1.
    expect(moved.sources.find((source) => source.sourceMatchId === "W4-2" && source.take === "loser")).toMatchObject(TO);
    expect(moved.sources.find((source) => source.sourceMatchId === "W4-1" && source.take === "loser")).toMatchObject(FROM);

    // A saved far move replays the same.
    const replayed = replayDoubleElimination(SEED_ORDER, moved.results, moved.moves, false, false, false, true, false, [10, 2]);
    expect(replayed.moves).toHaveLength(moved.moves.length);
    expect(replayed.matches).toEqual(moved.matches);
  });

  it("undo after the far move (rules § 4): the moved player's result undoes, and the re-entered loser follows the moved path", () => {
    const moved = recordDoubleEliminationMove(afterSeq76(), FROM.matchId, FROM.side, TO.matchId, TO.side);
    expect(canUndoDoubleEliminationResult(moved, "W4-2")).toEqual({ ok: true });
    const undone = clearDoubleEliminationResult(moved, "W4-2");
    expect(occupant(undone, TO)).toBeNull();
    expect(occupant(undone, FROM)).toBeNull();
    // Re-enter W4-2 the other way: its new loser goes to L6-2 seat 1, where 20 went.
    const reentered = recordDoubleEliminationResult(undone, "W4-2", 1);
    const newLoser = matchOf(reentered, "W4-2").slots[0];
    expect(newLoser).not.toBe(20);
    expect(occupant(reentered, TO)).toBe(newLoser);
    // W4-1's loser still lands in L6-1 seat 1.
    const both = recordDoubleEliminationResult(reentered, "W4-1", 0);
    expect(occupant(both, FROM)).toBe(matchOf(both, "W4-1").slots[1]);
  });
});
