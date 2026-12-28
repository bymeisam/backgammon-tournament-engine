import { describe, expect, it } from "vitest";
import {
  buildDoubleElimination,
  clearDoubleEliminationResult,
  parseDoubleEliminationResults,
  recordDoubleEliminationResult,
  recordDoubleEliminationWalkover,
  replayDoubleElimination,
  doubleEliminationMatchActions,
  doubleEliminationStandings,
  type DoubleEliminationState,
} from "./doubleElimination.engine";
import { doubleEliminationDisplayView } from "./stateView";
import { buildTournamentReport, outRows, resultNotice, resultText } from "./flowText";

// Rules § 9: a walkover is a result like any other, marked, with no score.

const fresh = (n: number): DoubleEliminationState => buildDoubleElimination(Array.from({ length: n }, (_, i) => i));
const matchOf = (state: DoubleEliminationState, id: string) => state.matches.find((m) => m.id === id)!;
const names = Array.from({ length: 16 }, (_, i) => `P${i}`);
const shape = (state: DoubleEliminationState) => state.matches.map(({ id, slots, status, winnerSide }) => ({ id, slots, status, winnerSide }));

/** Play every ready bracket match (not LL) with side 0 until `stop` is ready. */
function playUntilReady(state: DoubleEliminationState, stop: string): DoubleEliminationState {
  let next = state;
  for (let guard = 0; guard < 100 && matchOf(next, stop).status !== "ready"; guard++) {
    const ready = next.matches.find((m) => m.status === "ready" && m.bracket !== "luckyLoser")!;
    next = recordDoubleEliminationResult(next, ready.id, 0);
  }
  return next;
}

describe("walkover (rules § 9)", () => {
  it("moves both players exactly as a played result does, with no score and the mark", () => {
    const played = recordDoubleEliminationResult(fresh(8), "W1-1", 1, [7, 3]);
    const walked = recordDoubleEliminationWalkover(fresh(8), "W1-1", 1);
    expect(shape(walked)).toEqual(shape(played));
    const result = walked.results.find((r) => r.matchId === "W1-1")!;
    expect(result).toMatchObject({ matchId: "W1-1", winnerSide: 1, walkover: true });
    expect(result.scores).toBeUndefined();
  });

  it("refuses a match that isn't playable yet", () => {
    expect(() => recordDoubleEliminationWalkover(fresh(8), "W2-1", 0)).toThrow("not playable");
  });

  it("locks and undoes like a result (§ 4, § 8)", () => {
    let state = recordDoubleEliminationWalkover(fresh(8), "W1-1", 0);
    state = recordDoubleEliminationResult(state, "W1-2", 0);
    expect(doubleEliminationMatchActions(state)["W1-1"].kind).toBe("undo");
    state = recordDoubleEliminationResult(state, "W2-1", 0);
    expect(doubleEliminationMatchActions(state)["W1-1"]).toMatchObject({ kind: "locked", blockedBy: ["W2-1"] });
    state = clearDoubleEliminationResult(state, "W2-1");
    expect(doubleEliminationMatchActions(state)["W1-1"].kind).toBe("undo");
    state = clearDoubleEliminationResult(state, "W1-1");
    expect(matchOf(state, "W1-1").status).toBe("ready");
    expect(state.results.some((r) => r.matchId === "W1-1")).toBe(false);
  });

  it("replays the same from stored results, and the stored mark parses", () => {
    let state = recordDoubleEliminationWalkover(fresh(8), "W1-1", 0);
    state = recordDoubleEliminationResult(state, "W1-2", 1);
    const stored = JSON.parse(JSON.stringify(state.results));
    const replayed = replayDoubleElimination(state.seedOrder, parseDoubleEliminationResults(stored), []);
    expect(shape(replayed)).toEqual(shape(state));
    expect(replayed.results.find((r) => r.matchId === "W1-1")?.walkover).toBe(true);
    expect(() => parseDoubleEliminationResults([{ ...stored[0], walkover: false }])).toThrow();
    expect(() => parseDoubleEliminationResults([{ ...stored[0], walkover: "yes" }])).toThrow();
  });

  it("a played result entered over a walkover replaces it; a walkover over a played result drops the score", () => {
    const audit = { at: "2026-12-28T10:00:00Z", by: "td" };
    let state = recordDoubleEliminationWalkover(fresh(8), "W1-1", 0, audit);
    state = recordDoubleEliminationResult(state, "W1-1", 0, [7, 2], { at: "2026-12-28T10:05:00Z", by: "td" });
    let result = state.results.find((r) => r.matchId === "W1-1")!;
    expect(result.walkover).toBeUndefined();
    expect(result).toMatchObject({ scores: [7, 2], enteredAt: audit.at, changedAt: "2026-12-28T10:05:00Z" });
    state = recordDoubleEliminationWalkover(state, "W1-1", 0);
    result = state.results.find((r) => r.matchId === "W1-1")!;
    expect(result.walkover).toBe(true);
    expect(result.scores).toBeUndefined();
  });

  it("two walkovers put a player out", () => {
    let state = fresh(8);
    const leaver = matchOf(state, "W1-1").slots[1] as number;
    state = recordDoubleEliminationWalkover(state, "W1-1", 0);
    state = recordDoubleEliminationResult(state, "W1-2", 0);
    const losers = state.matches.find((m) => m.bracket === "losers" && m.slots.includes(leaver) && m.status === "ready")!;
    state = recordDoubleEliminationWalkover(state, losers.id, losers.slots[0] === leaver ? 1 : 0);
    expect(state.outOrder).toContain(leaver);
  });

  it("the final: the unbeaten player walks over, the reset is needed, and a walkover there makes the other player champion", () => {
    let state = playUntilReady(fresh(4), "F");
    const [unbeaten, oneLoss] = matchOf(state, "F").slots as [number, number];
    state = recordDoubleEliminationWalkover(state, "F", 1);
    expect(matchOf(state, "R").status).toBe("ready");
    expect(matchOf(state, "R").slots).toEqual(expect.arrayContaining([unbeaten, oneLoss]));
    const reset = matchOf(state, "R");
    state = recordDoubleEliminationWalkover(state, "R", reset.slots[0] === oneLoss ? 0 : 1);
    expect(doubleEliminationStandings(state).slice(0, 2)).toEqual([{ place: 1, player: oneLoss }, { place: 2, player: unbeaten }]);
  });

  it("the lucky-loser match can be a walkover, with no match length, and it replays", () => {
    let state = fresh(8);
    for (let guard = 0; guard < 50 && matchOf(state, "LL").status !== "luckyReady"; guard++) {
      const ready = state.matches.find((m) => m.status === "ready" && m.bracket !== "luckyLoser")!;
      state = recordDoubleEliminationResult(state, ready.id, 0);
    }
    state = recordDoubleEliminationWalkover(state, "LL", 1);
    expect(matchOf(state, "LL").status).toBe("done");
    const replayed = replayDoubleElimination(state.seedOrder, state.results, []);
    expect(matchOf(replayed, "LL")).toMatchObject({ status: "done", winnerSide: 1 });
  });
});

describe("walkover in the view and wording (rules § 9)", () => {
  const state = recordDoubleEliminationResult(recordDoubleEliminationWalkover(fresh(8), "W1-1", 0), "W1-2", 0, [7, 4]);
  const view = doubleEliminationDisplayView(state, names);
  const w11 = view.matches.find((m) => m.id === "W1-1")!;
  const through = w11.players[0] as { index: number; name: string };
  const gave = w11.players[1] as { index: number; name: string };

  it("marks the match and leaves the walkover out of standings' wins and matches played", () => {
    expect(w11.walkover).toBe(true);
    expect(w11.scores).toBeNull();
    expect(view.matches.find((m) => m.id === "W1-2")!.walkover).toBe(false);
    for (const player of [through, gave]) {
      const standing = view.standings.find((row) => row.player === player.index);
      if (standing) expect(standing).toMatchObject({ wins: 0, matchesPlayed: 0 });
    }
    expect(view.vanillaChartState!.results.find((r) => r.matchId === "W1-1")!.walkover).toBe(true);
  });

  it("says \"Walkover: A goes through\", and the save notice reads cleanly", () => {
    expect(resultText(w11, view)).toBe(`Walkover: ${through.name} goes through`);
    expect(resultNotice("saved", resultText(w11, view))).toBe(`Saved walkover: ${through.name} goes through.`);
    expect(resultNotice("undone", resultText(w11, view))).toBe(`Undone walkover: ${through.name} goes through.`);
    const played = view.matches.find((m) => m.id === "W1-2")!;
    expect(resultNotice("saved", resultText(played, view))).toMatch(/^Saved: .+ beat .+ 7–4\.$/);
  });

  it("the report lists the walkover for both players but counts it as neither a win nor a loss", () => {
    const report = buildTournamentReport(view);
    expect(report.find((row) => row.player.index === through.index)).toMatchObject({ wins: 0, losses: 0, lines: [{ text: `went through against ${gave.name} (walkover)` }] });
    expect(report.find((row) => row.player.index === gave.index)).toMatchObject({ wins: 0, losses: 0, lines: [{ text: `gave a walkover to ${through.name}` }] });
  });

  it("a player out by walkover is \"is out (walkover)\" in the Out list", () => {
    let out = state;
    const losers = out.matches.find((m) => m.bracket === "losers" && m.slots.includes(gave.index) && m.status === "ready")
      ?? (out = recordDoubleEliminationResult(out, "W1-3", 0), out = recordDoubleEliminationResult(out, "W1-4", 0), out.matches.find((m) => m.bracket === "losers" && m.slots.includes(gave.index) && m.status === "ready")!);
    out = recordDoubleEliminationWalkover(out, losers.id, losers.slots[0] === gave.index ? 1 : 0);
    const outView = doubleEliminationDisplayView(out, names);
    const row = outRows(outView).find((r) => r.player.index === gave.index)!;
    expect(row.text).toBe(`${gave.name} is out (walkover)`);
    // Both of their matches were walkovers: placed, but no wins and no matches played.
    expect(outView.standings.find((standing) => standing.player === gave.index)).toMatchObject({ wins: 0, matchesPlayed: 0 });
  });
});
