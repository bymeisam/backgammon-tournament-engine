import { describe, expect, it } from "vitest";
import {
  buildVanillaDoubleElimination,
  canUndoVanillaResult,
  clearVanillaResult,
  isOneLossFinal,
  isOneLossSemi,
  recordVanillaDrop,
  recordVanillaLuckyLoserResult,
  recordVanillaMove,
  recordVanillaResult,
  type VanillaMatch,
  type VanillaSide,
  type VanillaState,
} from "./doubleElimination.engine";
import { movableSpots, targetsFor } from "./moveRules";

// #429, tournament rules § 4: a result can be undone only while neither of
// its players has a recorded result in a later match. Nothing is cleared.

const seedOrder = (n: number) => Array.from({ length: n }, (_, i) => i);
const box = (state: VanillaState, id: string): VanillaMatch => state.matches.find((match) => match.id === id)!;
const winnerOf = (state: VanillaState, id: string): number => { const m = box(state, id); return m.slots[m.winnerSide!] as number; };
const loserOf = (state: VanillaState, id: string): number => { const m = box(state, id); return m.slots[1 - m.winnerSide!] as number; };
/** The seat a player sits in, among boxes still waiting or ready. */
const seatOf = (state: VanillaState, player: number, bracket: VanillaMatch["bracket"]): { matchId: string; side: VanillaSide } | null => {
  for (const match of state.matches) {
    if (match.bracket !== bracket || match.status === "done") continue;
    const side = match.slots.indexOf(player);
    if (side >= 0) return { matchId: match.id, side: side as VanillaSide };
  }
  return null;
};

describe("canUndoVanillaResult (#429)", () => {
  it("blocks A–B while the loser B has a later result, until that one is undone", () => {
    let state = buildVanillaDoubleElimination(seedOrder(8));
    state = recordVanillaResult(state, "W1-1", 0); // A beat B
    state = recordVanillaResult(state, "W1-2", 0);
    const b = loserOf(state, "W1-1");
    // B's next match is L1-1 (W1-1's and W1-2's losers).
    expect(box(state, "L1-1").slots).toContain(b);
    expect(canUndoVanillaResult(state, "W1-1")).toEqual({ ok: true });
    state = recordVanillaResult(state, "L1-1", box(state, "L1-1").slots[0] === b ? 0 : 1); // B beat C
    expect(canUndoVanillaResult(state, "W1-1")).toEqual({ ok: false, blockedBy: ["L1-1"] });
    state = clearVanillaResult(state, "L1-1");
    expect(canUndoVanillaResult(state, "W1-1")).toEqual({ ok: true });
  });

  it("blocks A–B while the winner A has a later result; A's next match with no result doesn't", () => {
    let state = buildVanillaDoubleElimination(seedOrder(8));
    state = recordVanillaResult(state, "W1-1", 0);
    state = recordVanillaResult(state, "W1-2", 0);
    // A–D (W2-1) is ready but has no result: free.
    expect(box(state, "W2-1").status).toBe("ready");
    expect(canUndoVanillaResult(state, "W1-1")).toEqual({ ok: true });
    state = recordVanillaResult(state, "W2-1", 1);
    expect(canUndoVanillaResult(state, "W1-1")).toEqual({ ok: false, blockedBy: ["W2-1"] });
    expect(canUndoVanillaResult(state, "W1-2")).toEqual({ ok: false, blockedBy: ["W2-1"] });
    expect(canUndoVanillaResult(state, "W2-1")).toEqual({ ok: true });
  });

  it("lists the player's next match first when several later results block", () => {
    let state = buildVanillaDoubleElimination(seedOrder(8));
    for (const id of ["W1-1", "W1-2", "W2-1"]) state = recordVanillaResult(state, id, 0);
    const a = winnerOf(state, "W2-1");
    state = recordVanillaResult(state, "W1-3", 0);
    state = recordVanillaResult(state, "W1-4", 0);
    state = recordVanillaResult(state, "W2-2", 0);
    state = recordVanillaResult(state, "W3-1", box(state, "W3-1").slots[0] === a ? 0 : 1);
    const check = canUndoVanillaResult(state, "W1-1");
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.blockedBy[0]).toBe("W2-1");
  });

  it("undoing a swapped player's result never undoes the move: the new loser takes the moved seat (§ 4 example)", () => {
    let state = buildVanillaDoubleElimination(seedOrder(8));
    state = recordVanillaResult(state, "W1-3", 0);
    state = recordVanillaResult(state, "W1-2", 0);
    const ali = loserOf(state, "W1-3");
    const bob = loserOf(state, "W1-2");
    const aliSeat = seatOf(state, ali, "losers")!;
    const bobSeat = seatOf(state, bob, "losers")!;
    state = recordVanillaMove(state, aliSeat.matchId, aliSeat.side, bobSeat.matchId, bobSeat.side);
    // After the swap Ali sits in Bob's old seat and Bob in Ali's.
    expect(box(state, bobSeat.matchId).slots[bobSeat.side]).toBe(ali);
    expect(box(state, aliSeat.matchId).slots[aliSeat.side]).toBe(bob);
    const moves = state.moves;
    expect(canUndoVanillaResult(state, "W1-3")).toEqual({ ok: true });

    state = clearVanillaResult(state, "W1-3");
    expect(state.moves).toEqual(moves);
    expect(box(state, bobSeat.matchId).slots[bobSeat.side]).toBeNull(); // Ali left losers
    expect(box(state, aliSeat.matchId).slots[aliSeat.side]).toBe(bob); // Bob untouched
    expect(state.results.map((r) => r.matchId)).toEqual(["W1-2"]);

    state = recordVanillaResult(state, "W1-3", 1); // the other player loses this time
    const newLoser = loserOf(state, "W1-3");
    expect(newLoser).not.toBe(ali);
    expect(box(state, bobSeat.matchId).slots[bobSeat.side]).toBe(newLoser);
    expect(box(state, aliSeat.matchId).slots[aliSeat.side]).toBe(bob);
    expect(state.moves).toEqual(moves);
  });

  it("blocks the final while the reset has a result", () => {
    let state = buildVanillaDoubleElimination(seedOrder(4));
    for (let guard = 0; guard < 40 && box(state, "F").status !== "ready"; guard++) {
      const next = state.matches.find((match) => match.status === "ready" && match.id !== "F" && match.id !== "LL");
      if (!next) break;
      state = recordVanillaResult(state, next.id, 0);
    }
    expect(box(state, "F").status).toBe("ready");
    state = recordVanillaResult(state, "F", 1); // the one-loss player wins: a reset
    expect(box(state, "R").status).toBe("ready");
    expect(canUndoVanillaResult(state, "F")).toEqual({ ok: true }); // R has no result yet
    state = recordVanillaResult(state, "R", 0);
    expect(canUndoVanillaResult(state, "F")).toEqual({ ok: false, blockedBy: ["R"] });
    expect(canUndoVanillaResult(state, "R")).toEqual({ ok: true });
  });

  it("blocks a player's second-loss match while the lucky-loser match has a result with them", () => {
    let state = buildVanillaDoubleElimination(seedOrder(8));
    for (let guard = 0; guard < 60 && box(state, "LL").status !== "luckyReady"; guard++) {
      const next = state.matches.find((match) => match.status === "ready" && match.id !== "LL");
      if (!next) break;
      state = recordVanillaResult(state, next.id, 0);
    }
    expect(box(state, "LL").status).toBe("luckyReady");
    const [first] = box(state, "LL").slots as [number, number];
    const out = state.results.find((r) => r.matchId.startsWith("L") && r.players[1 - r.winnerSide] === first)!;
    const before = canUndoVanillaResult(state, out.matchId);
    state = recordVanillaLuckyLoserResult(state, 0, 3);
    const after = canUndoVanillaResult(state, out.matchId);
    expect(after.ok).toBe(false);
    if (!after.ok) expect(after.blockedBy).toContain("LL");
    // Before LL had a result, only real later results could block it.
    if (!before.ok) expect(before.blockedBy).not.toContain("LL");
  });

  it("says no for a match with no result", () => {
    const state = buildVanillaDoubleElimination(seedOrder(8));
    expect(canUndoVanillaResult(state, "W1-1")).toEqual({ ok: false, blockedBy: [] });
  });

  /** Small seeded PRNG so a failing sequence can be reproduced. */
  const prng = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const resultKey = (state: VanillaState, except: string) => state.results.filter((r) => r.matchId !== except).map((r) => `${r.matchId}:${r.players}:${r.winnerSide}:${r.seq}`).sort();
  const skipped = (state: VanillaState) => state.matches.filter((m) => m.status === "skipped").map((m) => m.id).sort();

  it.each([6, 11, 21])("whenever canUndo is true, undo drops no other result, move or skipped match (%i players)", (n) => {
    let checked = 0;
    let drops = 0;
    for (const runSeed of [1, 2, 3, 4]) {
      const random = prng(n * 1000 + runSeed);
      const pick = <T,>(items: T[]): T => items[Math.floor(random() * items.length)];
      let state: VanillaState = buildVanillaDoubleElimination(seedOrder(n));
      for (let step = 0; step < 120; step++) {
        const froms = movableSpots(state).filter((from) => targetsFor(state, from).length > 0);
        // The matches the store lets an owner mark "Not played" (dropMatch).
        const droppable = state.matches.filter((m) => (m.status === "ready" || m.status === "waiting") && (m.id === "F" || m.id === "LL" || isOneLossFinal(m) || isOneLossSemi(state, m)));
        const roll = random();
        if (roll < 0.06 && droppable.length) {
          state = recordVanillaDrop(state, pick(droppable).id);
          drops++;
        } else if (roll < 0.3 && froms.length) {
          const from = pick(froms);
          const to = pick(targetsFor(state, from));
          state = recordVanillaMove(state, from.matchId, from.side, to.matchId, to.side);
        } else {
          const ready = state.matches.filter((m) => m.status === "ready" || m.status === "luckyReady");
          if (!ready.length) break;
          const m = pick(ready);
          state = m.id === "LL" ? recordVanillaLuckyLoserResult(state, random() < 0.5 ? 0 : 1, 3) : recordVanillaResult(state, m.id, random() < 0.5 ? 0 : 1);
        }
        if (step % 3 !== 0) continue;
        for (const result of state.results) {
          const check = canUndoVanillaResult(state, result.matchId);
          if (!check.ok) {
            // Blocked means the replay really would lose a later result, or (§ 8, #430:
            // Not played counts as a result) change who sits in a skipped match.
            expect(check.blockedBy.length).toBeGreaterThan(0);
            const cleared = clearVanillaResult(state, result.matchId);
            const lost = resultKey(state, result.matchId).filter((key) => !resultKey(cleared, result.matchId).includes(key));
            const skippedSlots = (s: VanillaState) => JSON.stringify(s.matches.filter((m) => m.status === "skipped").map((m) => [m.id, m.slots]));
            expect(lost.length > 0 || skippedSlots(cleared) !== skippedSlots(state), `seed ${runSeed} step ${step} blocked ${result.matchId}`).toBe(true);
            continue;
          }
          const next = clearVanillaResult(state, result.matchId);
          const where = `seed ${runSeed} step ${step} undo ${result.matchId}`;
          expect(next.results.some((r) => r.matchId === result.matchId), where).toBe(false);
          expect(resultKey(next, result.matchId), where).toEqual(resultKey(state, result.matchId));
          expect(next.moves ?? [], where).toEqual(state.moves ?? []);
          expect(skipped(next), where).toEqual(skipped(state));
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(20);
    expect(drops, "some runs marked a match not played").toBeGreaterThan(0);
  }, 60_000);
});
