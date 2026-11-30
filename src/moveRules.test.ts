import { describe, expect, it } from "vitest";
import { buildVanillaDoubleElimination, isNewcomerSpot, recordVanillaMove, recordVanillaResult, vanillaMoveAllowed, type VanillaMatch, type VanillaSide, type VanillaState } from "./doubleElimination.engine";
import { canMoveTo, canPickForMove, losersWindow, movableSpots, targetsFor, type MoveSlot } from "./moveRules";

const SIZES = [7, 8, 10, 13, 16];

function fresh(n: number): VanillaState {
  return buildVanillaDoubleElimination(Array.from({ length: n }, (_, i) => i));
}

/** Every playable match in this bracket round won by side 0. */
function playRound(state: VanillaState, bracket: VanillaMatch["bracket"], round: number): VanillaState {
  let next = state;
  for (const match of next.matches.filter((m) => m.bracket === bracket && m.round === round && m.status === "ready")) next = recordVanillaResult(next, match.id, 0);
  return next;
}

const afterRoundOne = (n: number): VanillaState => playRound(fresh(n), "winners", 1);
const places = (state: VanillaState): MoveSlot[] => state.matches.flatMap((match) => ([0, 1] as const).map((side) => ({ matchId: match.id, side })));
const matchOf = (state: VanillaState, id: string): VanillaMatch => state.matches.find((match) => match.id === id)!;
const occupant = (state: VanillaState, place: MoveSlot) => matchOf(state, place.matchId).slots[place.side];

/** Losers places held by a player who reached them through a losers bye (fed by "Winner of" a bye match). */
function byeThroughPlaces(state: VanillaState): MoveSlot[] {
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
    for (const place of newcomers) expect(canPickForMove(state, place.matchId, place.side), `${place.matchId}:${place.side}`).toBe(true);
    for (const place of byeThroughPlaces(state)) expect(canPickForMove(state, place.matchId, place.side), `${place.matchId}:${place.side}`).toBe(true);
  });

  it("13 players after round one: the three players who came through a losers bye can be picked (the #418 bug)", () => {
    const state = afterRoundOne(13);
    const through = byeThroughPlaces(state);
    expect(through).toHaveLength(3);
    for (const place of through) {
      expect(canPickForMove(state, place.matchId, place.side)).toBe(true);
      // And each one has somewhere to go.
      expect(places(state).some((to) => canMoveTo(state, place, to))).toBe(true);
    }
  });

  it("the window is the first two drawn columns still open: 10 players have no drawn first losers column after round one", () => {
    expect(losersWindow(afterRoundOne(8))).toEqual([1, 2]);
    expect(losersWindow(afterRoundOne(13))).toEqual([1, 2]);
    expect(losersWindow(afterRoundOne(10))).toEqual([2, 3]);
  });

  it.each([8, 16])("the window slides once column 1 is played (%i players): column 1 is no longer a target, column 2 newcomers still swap", (n) => {
    let state = afterRoundOne(n);
    state = playRound(state, "winners", 2);
    expect(losersWindow(state)).toEqual([1, 2]);
    const dropIn = places(state).find((place) => matchOf(state, place.matchId).bracket === "losers" && matchOf(state, place.matchId).round === 2 && typeof occupant(state, place) === "number")!;
    // Before column 1 is played, column 3 is outside the window (and its seats wait for losers-match winners anyway).
    for (const to of places(state).filter((place) => matchOf(state, place.matchId).bracket === "losers" && matchOf(state, place.matchId).round === 3)) expect(canMoveTo(state, dropIn, to)).toBe(false);
    expect(targetsFor(state, dropIn).some((to) => matchOf(state, to.matchId).round === 1)).toBe(true);

    state = playRound(state, "losers", 1);
    expect(losersWindow(state)).toEqual([2, 3]);
    const newcomers = movableSpots(state).filter((place) => matchOf(state, place.matchId).bracket === "losers" && matchOf(state, place.matchId).round === 2);
    expect(newcomers.length).toBe(state.matches.filter((m) => m.bracket === "winners" && m.round === 2).length);
    for (const from of newcomers) {
      expect(targetsFor(state, from).length).toBeGreaterThan(0);
      for (const to of targetsFor(state, from)) expect([2, 3]).toContain(matchOf(state, to.matchId).round);
      for (const to of places(state).filter((place) => matchOf(state, place.matchId).bracket === "losers" && matchOf(state, place.matchId).round === 1)) expect(canMoveTo(state, from, to)).toBe(false);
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
    state = recordVanillaResult(state, playable.id, 0);
    const winner = playable.slots[0] as number;
    const held = places(state).find((place) => matchOf(state, place.matchId).bracket === "losers" && matchOf(state, place.matchId).status !== "done" && occupant(state, place) === winner)!;
    expect(held).toBeDefined();
    expect(canPickForMove(state, held.matchId, held.side)).toBe(false);
    for (const from of places(state).filter((place) => canPickForMove(state, place.matchId, place.side))) expect(canMoveTo(state, from, held)).toBe(false);
  });

  it("a second and third move in one losers Edit session still work (13 players)", () => {
    let state = afterRoundOne(13);
    for (let move = 1; move <= 3; move++) {
      const from = places(state).find((place) => matchOf(state, place.matchId).bracket === "losers" && canPickForMove(state, place.matchId, place.side) && places(state).some((to) => canMoveTo(state, place, to)))!;
      expect(from, `move ${move}`).toBeDefined();
      const to = places(state).find((place) => canMoveTo(state, from, place))!;
      const player = occupant(state, from) as number;
      state = recordVanillaMove(state, from.matchId, from.side, to.matchId, to.side);
      // The moved newcomer is still a newcomer in their new place.
      expect(canPickForMove(state, to.matchId, to.side), `move ${move}`).toBe(occupant(state, to) === player);
    }
    expect(state.moves).toHaveLength(3);
  });
});

describe("moveRules: winners (#424)", () => {
  /** 13 players with one real round-one match played: byes advanced, one R1 winner in round two. */
  function partway() {
    const start = fresh(13);
    const played = start.matches.find((match) => match.bracket === "winners" && match.round === 1 && match.status === "ready")!;
    const state = recordVanillaResult(start, played.id, 0);
    const winner = played.slots[0] as number;
    const winnerPlace = places(state).find((place) => matchOf(state, place.matchId).round === 2 && matchOf(state, place.matchId).bracket === "winners" && occupant(state, place) === winner)!;
    const byeOrigin = state.matches.find((match) => match.bracket === "winners" && match.round === 1 && match.status === "bye")!;
    const byeSide = byeOrigin.slots.findIndex((slot) => typeof slot === "number") as VanillaSide;
    const byePlayer = byeOrigin.slots[byeSide] as number;
    const byeR2 = places(state).find((place) => matchOf(state, place.matchId).round === 2 && matchOf(state, place.matchId).bracket === "winners" && occupant(state, place) === byePlayer)!;
    const unplayed = state.matches.find((match) => match.bracket === "winners" && match.round === 1 && match.status === "ready")!;
    return { state, winnerPlace, byeOrigin: { matchId: byeOrigin.id, side: byeSide }, byeR2, unplayed: { matchId: unplayed.id, side: 0 as VanillaSide } };
  }

  it("an unplayed round-one player and a bye-advanced round-two player can be picked and move within rounds 1–2", () => {
    const { state, byeOrigin, byeR2, unplayed } = partway();
    expect(canPickForMove(state, unplayed.matchId, unplayed.side)).toBe(true);
    expect(canPickForMove(state, byeOrigin.matchId, byeOrigin.side)).toBe(true);
    expect(canPickForMove(state, byeR2.matchId, byeR2.side)).toBe(true);
    // Edit draw swaps the bye player's round-one place with an unplayed player's.
    expect(canMoveTo(state, unplayed, byeOrigin)).toBe(true);
    expect(canMoveTo(state, byeOrigin, unplayed)).toBe(true);
    // Round two: two bye-advanced players can swap places.
    const otherByeR2 = places(state).find((place) => place.matchId !== byeR2.matchId && matchOf(state, place.matchId).bracket === "winners" && matchOf(state, place.matchId).round === 2 && canPickForMove(state, place.matchId, place.side))!;
    expect(canMoveTo(state, byeR2, otherByeR2)).toBe(true);
  });

  it("a round-one winner sitting in round two can't be picked or targeted", () => {
    const { state, winnerPlace, byeOrigin, byeR2, unplayed } = partway();
    expect(canPickForMove(state, winnerPlace.matchId, winnerPlace.side)).toBe(false);
    for (const from of [byeOrigin, byeR2, unplayed]) expect(canMoveTo(state, from, winnerPlace)).toBe(false);
  });

  it.each(SIZES)("after round one with %i players, no played round-one match or its players can be picked", (n) => {
    const state = afterRoundOne(n);
    for (const match of state.matches.filter((m) => m.bracket === "winners" && m.round <= 2)) {
      for (const side of [0, 1] as const) {
        const player = match.slots[side];
        if (typeof player === "number" && state.results.some((result) => result.players.includes(player))) expect(canPickForMove(state, match.id, side)).toBe(false);
      }
    }
  });
});

describe("moveRules: both brackets (#424)", () => {
  it.each(SIZES)("canPickForMove and canMoveTo are movableSpots and targetsFor, and the engine accepts every target (%i players after round one)", (n) => {
    const state = afterRoundOne(n);
    const visible = places(state).filter((place) => !matchOf(state, place.matchId).slots.includes("bye"));
    for (const from of visible) {
      expect(canPickForMove(state, from.matchId, from.side)).toBe(movableSpots(state).some((spot) => spot.matchId === from.matchId && spot.side === from.side));
      const targets = targetsFor(state, from);
      for (const to of visible) expect(canMoveTo(state, from, to)).toBe(targets.some((spot) => spot.matchId === to.matchId && spot.side === to.side));
      for (const to of targets) expect(vanillaMoveAllowed(state, from.matchId, from.side, to.matchId, to.side)).toBe(true);
    }
  });

  it.each(SIZES)("a match with a result is never picked or targeted (%i players after round one)", (n) => {
    const state = afterRoundOne(n);
    const done = new Set(state.results.map((result) => result.matchId));
    for (const place of places(state).filter((p) => done.has(p.matchId))) {
      expect(canPickForMove(state, place.matchId, place.side)).toBe(false);
      for (const from of places(state)) expect(canMoveTo(state, from, place)).toBe(false);
    }
  });
});

describe("moveRules: the #427 rule", () => {
  const spot = (matchId: string, side: VanillaSide): MoveSlot => ({ matchId, side });
  const hasSpot = (list: MoveSlot[], place: MoveSlot): boolean => list.some((item) => item.matchId === place.matchId && item.side === place.side);

  it.each([...SIZES, 19, 20, 21])("movable spots are exactly the visible newcomer spots that hold a player, in a box with no result (%i players)", (n) => {
    for (const state of [fresh(n), afterRoundOne(n), playRound(afterRoundOne(n), "winners", 2)]) {
      const expected = places(state).filter((place) => {
        const match = matchOf(state, place.matchId);
        return (match.bracket === "winners" || match.bracket === "losers") && ["ready", "waiting"].includes(match.status) && !match.slots.includes("bye") &&
          !state.results.some((result) => result.matchId === match.id) && typeof match.slots[place.side] === "number" && isNewcomerSpot(state, place.matchId, place.side);
      });
      expect(movableSpots(state)).toEqual(expected);
    }
  });

  it("winners: W1 seats in real matches and W2 bye advancers can be picked, with no column limit, and every target is a swap", () => {
    const state = fresh(13);
    const picks = movableSpots(state);
    const w2 = picks.filter((place) => matchOf(state, place.matchId).bracket === "winners" && matchOf(state, place.matchId).round === 2);
    const byeBoxes = state.matches.filter((match) => match.bracket === "winners" && match.round === 1 && match.status === "bye");
    expect(w2).toHaveLength(byeBoxes.length);
    for (const from of picks.filter((place) => matchOf(state, place.matchId).bracket === "winners")) {
      for (const to of targetsFor(state, from)) expect(typeof occupant(state, to)).toBe("number");
    }
  });

  it("winners: an empty W2 seat (waiting for a real match's winner) is never a target", () => {
    const state = fresh(13);
    const empty = places(state).filter((place) => matchOf(state, place.matchId).bracket === "winners" && matchOf(state, place.matchId).round === 2 && occupant(state, place) === null);
    expect(empty.length).toBeGreaterThan(0);
    for (const from of movableSpots(state)) for (const to of empty) expect(hasSpot(targetsFor(state, from), to)).toBe(false);
  });

  it("winners: a drawn W1 player swaps with a W2 bye advancer; the draw changes, the winners tree doesn't", () => {
    const state = fresh(6);
    // 6 players: W1-1 = [0, bye] sends player 0 to W2-1 s0; W1-2 = [3, 4] is a real match.
    expect(matchOf(state, "W1-1").slots).toEqual([0, "bye"]);
    expect(matchOf(state, "W2-1").slots[0]).toBe(0);
    expect(canMoveTo(state, spot("W1-2", 0), spot("W2-1", 0))).toBe(true);
    const moved = recordVanillaMove(state, "W1-2", 0, "W2-1", 0);
    expect(matchOf(moved, "W1-1").slots).toEqual([3, "bye"]);
    expect(matchOf(moved, "W2-1").slots[0]).toBe(3);
    expect(matchOf(moved, "W1-2").slots).toEqual([0, 4]);
    expect(moved.sources).toEqual(state.sources);
  });

  it("losers: a seat waiting for a losers-match winner is never a target", () => {
    const state = afterRoundOne(8);
    // L2-1 s0 waits for L1-1's winner.
    expect(occupant(state, spot("L2-1", 0))).toBeNull();
    expect(isNewcomerSpot(state, "L2-1", 0)).toBe(false);
    for (const from of movableSpots(state)) expect(hasSpot(targetsFor(state, from), spot("L2-1", 0))).toBe(false);
  });

  it("losers: an empty seat fed by an unplayed drop-down is a target; the move swaps the two drop-down arrows", () => {
    const state = afterRoundOne(8);
    const player = occupant(state, spot("L1-1", 0));
    // L2-1 s1 waits for W2-2's loser.
    expect(occupant(state, spot("L2-1", 1))).toBeNull();
    expect(canMoveTo(state, spot("L1-1", 0), spot("L2-1", 1))).toBe(true);
    let moved: VanillaState = recordVanillaMove(state, "L1-1", 0, "L2-1", 1);
    expect(occupant(moved, spot("L2-1", 1))).toBe(player);
    expect(occupant(moved, spot("L1-1", 0))).toBeNull();
    expect(moved.sources.find((source) => source.sourceMatchId === "W1-1" && source.take === "loser")).toMatchObject({ matchId: "L2-1", side: 1 });
    expect(moved.sources.find((source) => source.sourceMatchId === "W2-2" && source.take === "loser")).toMatchObject({ matchId: "L1-1", side: 0 });
    moved = recordVanillaResult(moved, "W2-2", 0);
    expect(occupant(moved, spot("L1-1", 0))).toBe(matchOf(moved, "W2-2").slots[1]);
  });

  it("losers: a newcomer far beyond the window can be picked, but only targets the first two open columns", () => {
    let state = afterRoundOne(16);
    state = playRound(state, "winners", 2);
    state = playRound(state, "winners", 3);
    expect(losersWindow(state)).toEqual([1, 2]);
    const far = movableSpots(state).filter((place) => matchOf(state, place.matchId).bracket === "losers" && matchOf(state, place.matchId).round === 4);
    expect(far.length).toBeGreaterThan(0);
    for (const from of far) {
      expect(canPickForMove(state, from.matchId, from.side)).toBe(true);
      const targets = targetsFor(state, from);
      expect(targets.length).toBeGreaterThan(0);
      for (const to of targets) expect([1, 2]).toContain(matchOf(state, to.matchId).round);
    }
  });

  it("targets stay in the picked player's bracket, never include the picked seat's own box, a bye seat or a box with a result", () => {
    let state = afterRoundOne(13);
    const ready = state.matches.find((match) => match.bracket === "losers" && match.status === "ready")!;
    state = recordVanillaResult(state, ready.id, 0);
    for (const from of movableSpots(state)) {
      const bracket = matchOf(state, from.matchId).bracket;
      for (const to of targetsFor(state, from)) {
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
    expect(canPickForMove(state, "L2-1", 1)).toBe(false); // empty
    expect(targetsFor(state, spot("L2-1", 1))).toEqual([]);
    expect(targetsFor(state, spot("W2-1", 0))).toEqual([]); // a round-one winner
  });
});
