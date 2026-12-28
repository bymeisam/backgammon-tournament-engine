import { describe, expect, it } from "vitest";
import { buildDoubleElimination, isOneLossFinal, isOneLossSemi, recordDoubleEliminationDrop, recordDoubleEliminationLuckyLoserResult, recordDoubleEliminationResult, type DoubleEliminationState } from "./doubleElimination.engine";
import {
  duplicateName,
  finishingPlaces,
  formatPlayedOn,
  lossesGoingIn,
  luckyLoserMatchView,
  matchRows,
  parsePlayerLines,
  playedSummary,
  roundGroups,
  slotSources,
} from "./display";
import { testDisplayView } from "./testView";
import type { TournamentDisplayView } from "./types";

const NAMES = ["Ana", "Ben", "Cy", "Dee", "Eve", "Fay", "Gus", "Hal"];

function viewOf(state: DoubleEliminationState): TournamentDisplayView {
  return testDisplayView(state, NAMES);
}

/** Plays ready engine matches through the champion and lucky-loser result. */
function playOut(state: DoubleEliminationState, pick: (id: string) => 0 | 1 = () => 0): DoubleEliminationState {
  let s = state;
  for (let guard = 0; guard < 100; guard++) {
    const ready = s.matches.find((m) => m.status === "ready" || m.status === "luckyReady");
    if (!ready) break;
    const side = pick(ready.id);
    s = ready.id === "LL"
      ? recordDoubleEliminationLuckyLoserResult(s, side, 7, side === 0 ? [7, 3] : [3, 7])
      : recordDoubleEliminationResult(s, ready.id, side, side === 0 ? [7, 3] : [3, 7]);
  }
  return s;
}
const build = (n: number, luckyLoser = false): DoubleEliminationState => ({ ...buildDoubleElimination(Array.from({ length: n }, (_, i) => i)), luckyLoserEnabled: luckyLoser });
const win = (state: DoubleEliminationState, id: string, side: 0 | 1 = 0, scores: [number, number] = side === 0 ? [7, 3] : [3, 7]): DoubleEliminationState =>
  id === "LL" ? recordDoubleEliminationLuckyLoserResult(state, side, 7, scores) : recordDoubleEliminationResult(state, id, side, scores);

describe("display helpers", () => {
  it("formats the played-on day without a time zone shift", () => {
    expect(formatPlayedOn("2026-10-19")).toBe("Mon 19 Oct 2026");
  });

  it("orders round groups as the evening plays them (fixed losers)", () => {
    const view = viewOf(build(8));
    expect(roundGroups(view).map((g) => g.key)).toEqual(["W1", "L1", "W2", "L2", "L3", "W3", "L4", "F", "R"]);
    expect(roundGroups(view).find((g) => g.key === "W3")?.name).toBe("Winners final");
    expect(roundGroups(view).find((g) => g.key === "L4")?.name).toBe("Losers final");
  });


  it("gives each match its losses going in", () => {
    expect([lossesGoingIn({ bracket: "winners" }, 1), lossesGoingIn({ bracket: "losers" }, 0)]).toEqual([0, 1]);
    expect([lossesGoingIn({ bracket: "final" }, 0), lossesGoingIn({ bracket: "final" }, 1), lossesGoingIn({ bracket: "reset" }, 0)]).toEqual([0, 1, 1]);
  });

  it("builds rows: references, a played match's winner and dropped loser", () => {
    let state = build(8);
    let view = viewOf(state);
    const sources = slotSources(view.matches);
    const w2 = view.matches.find((m) => m.id === "W2-1")!;
    expect(matchRows(w2, view, sources)).toEqual([
      { kind: "pending", text: "Winner of W1-1", ref: "W1-1" },
      { kind: "pending", text: "Winner of W1-2", ref: "W1-2" },
    ]);
    state = win(state, "W1-1", 0, [7, 2]);
    view = viewOf(state);
    const w1 = view.matches.find((m) => m.id === "W1-1")!;
    const rows = matchRows(w1, view, slotSources(view.matches));
    expect(rows[0]).toMatchObject({ kind: "player", result: "won", score: 7, after: null });
    expect(rows[1]).toMatchObject({ kind: "player", result: "lost", score: 2, after: w1.loserTo!.matchId });
  });

  it("marks a losers-match loser out and follows the fixed bracket route", () => {
    let state = build(4);
    state = win(state, "W1-1");
    state = win(state, "W1-2");
    let view = viewOf(state);
    const w1 = view.matches.find((m) => m.id === "W1-1")!;
    expect(matchRows(w1, view, slotSources(view.matches))[1]).toMatchObject({ after: "L1-1" });
    state = win(state, "L1-1");
    view = viewOf(state);
    const l1 = view.matches.find((m) => m.id === "L1-1")!;
    expect(matchRows(l1, view, slotSources(view.matches))[1]).toMatchObject({ after: "out" });
  });

  it("shows a bye as one row, and explains when the reset is played", () => {
    const view = viewOf(playOut(build(5)));
    const bye = view.matches.find((m) => m.status === "bye" && m.bracket === "winners")!;
    expect(matchRows(bye, view, slotSources(view.matches))).toEqual([expect.objectContaining({ kind: "player", bye: true })]);
    const reset = view.matches.find((m) => m.bracket === "reset")!;
    expect(matchRows(reset, view, slotSources(view.matches))[0]).toMatchObject({ kind: "note", text: "Played only if the losers-side winner wins the final." });
  });

  it("omits round-1 and losers-side bye matches, and marks the advancing player once in the next round", () => {
    const view = viewOf(build(21));
    const groups = roundGroups(view);
    expect(groups.find((group) => group.key === "W1")?.matches).toHaveLength(5);
    expect(groups.flatMap((group) => group.matches).some((match) => match.status === "bye" || (match.bracket === "losers" && match.players.includes("bye")))).toBe(false);
    const advanced = view.matches.find((match) => match.bracket === "winners" && match.round === 2 && match.players.some((player) => player !== null && player !== "bye"))!;
    expect(matchRows(advanced, view, slotSources(view.matches))).toContainEqual(expect.objectContaining({ kind: "player", bye: true }));
  });

  it.each([
    { n: 13, winners: [5, 4, 2, 1], losers: [1, 4, 2, 2, 1, 1] },
    { n: 17, winners: [1, 8, 4, 2, 1], losers: [1, 4, 4, 2, 2, 1, 1] },
    { n: 21, winners: [5, 8, 4, 2, 1], losers: [5, 4, 4, 2, 2, 1, 1] },
  ])("draws the printed $n-player shape with empty bye rounds omitted", ({ n, winners, losers }) => {
    const view = viewOf(build(n));
    const groups = roundGroups(view);
    expect(groups.filter((group) => group.key.startsWith("W")).map((group) => group.matches.length)).toEqual(winners);
    expect(groups.filter((group) => group.key.startsWith("L")).map((group) => group.matches.length)).toEqual(losers);
    expect(groups.every((group) => group.matches.length > 0)).toBe(true);
  });

  it("does not show a bye cue on the losers side", () => {
    const view = viewOf(build(21));
    const firstVisibleLosersMatch = view.matches.find((match) => match.id === "L2-1")!;
    expect(matchRows(firstVisibleLosersMatch, view, slotSources(view.matches))).not.toContainEqual(expect.objectContaining({ text: "Advances by bye" }));
    expect(matchRows(firstVisibleLosersMatch, view, slotSources(view.matches)).filter((row) => row.kind === "player")).toEqual(
      expect.not.arrayContaining([expect.objectContaining({ bye: true })]),
    );
  });

  it("does not repeat players in later-round winner byes", () => {
    const view = viewOf(build(21));
    const visible = roundGroups(view).flatMap((group) => group.matches);
    expect(visible.some((match) => match.bracket === "winners" && match.status === "bye")).toBe(false);
  });

  it("counts played matches against 2N - 2, plus the reset once it's on", () => {
    const fresh = viewOf(build(8));
    expect(playedSummary(fresh)).toEqual({ played: 0, total: 14, luckyLoserPlayed: null });
    // The losers-side player wins the final: the reset is played.
    const done = viewOf(playOut(build(8), (id) => (id === "F" ? 1 : 0)));
    expect(playedSummary(done)).toEqual({ played: 15, total: 15, luckyLoserPlayed: null });
  });

  it("works out the champion line and the next places", () => {
    const state = playOut(build(8), (id) => (id === "F" ? 1 : 0));
    const view = viewOf(state);
    const places = finishingPlaces(view)!;
    expect(places.champion).toEqual(view.champion);
    expect(places.line).toMatch(/^won the reset 7–3 against /);
    expect(places.places.map((p) => p.label)).toEqual(view.standings.filter((row) => row.place >= 2 && row.place <= 4).map((row) => ({ 2: "Runner-up", 3: "3rd", 4: "4th" } as Record<number, string>)[row.place]));
    // The reset's side 0 (the final's loser) wins it, so the losers-side champion is runner-up.
    const final = view.matches.find((m) => m.id === "F")!;
    expect(places.champion.index).toBe((final.players[1] as { index: number }).index);
    expect(places.places[0].player.index).toBe((final.players[0] as { index: number }).index);
  });

  it("uses the standings for a drawn one-loss semi in a 21-player field", () => {
    let state = build(21);
    const semi = state.matches.find((match) => isOneLossSemi(state, match))!;
    const unbeatenFinal = state.matches.find((match) => match.bracket === "winners" && match.winnerTo?.matchId === "F" && match.winnerTo.side === 0)!;
    for (let guard = 0; guard < 100; guard++) {
      const ready = state.matches.find((match) => match.status === "ready" && match.id !== unbeatenFinal.id && match.id !== "F" && match.id !== "R" && !isOneLossSemi(state, match) && !isOneLossFinal(match));
      if (!ready) break;
      state = recordDoubleEliminationResult(state, ready.id, 0);
    }
    const currentSemi = state.matches.find((match) => match.id === semi.id)!;
    expect(currentSemi.status).toBe("ready");
    const semiPlayers = currentSemi.slots.filter((player): player is number => typeof player === "number").sort((a, b) => a - b);
    expect(state.matches.find((match) => match.id === unbeatenFinal.id)?.status).toBe("ready");
    state = recordDoubleEliminationDrop(state, semi.id, true);
    expect(state.oneLossSemiDraw).toBe(true);
    expect(state.matches.find((match) => match.id === "F")?.status).toBe("skipped");
    expect(state.matches.find((match) => match.id === "R")?.status).toBe("skipped");
    expect(state.matches.find(isOneLossFinal)?.status).toBe("skipped");
    // The drawn semi's box names its players (#431).
    const drawnView = viewOf(state);
    const semiNames = semiPlayers.map((index) => drawnView.players[index].name);
    const semiRows = matchRows(drawnView.matches.find((match) => match.id === semi.id)!, drawnView, slotSources(drawnView.matches));
    expect(semiRows).toEqual([{ kind: "note", text: expect.stringMatching(/^.+ v .+: drawn\.$/) }]);
    for (const name of semiNames) expect((semiRows[0] as { text: string }).text).toContain(name);
    // The matches skipped with it are not drawn: they read "Not needed" (#431).
    for (const id of ["F", state.matches.find(isOneLossFinal)!.id]) {
      const rows = matchRows(drawnView.matches.find((match) => match.id === id)!, drawnView, slotSources(drawnView.matches));
      expect(rows).toEqual([{ kind: "note", text: expect.stringMatching(/^Not needed/) }]);
    }
    // A match End closes is its own skip, so it reads as drawn.
    const ended = viewOf(recordDoubleEliminationDrop(state, unbeatenFinal.id));
    expect(matchRows(ended.matches.find((match) => match.id === unbeatenFinal.id)!, ended, slotSources(ended.matches))).toEqual([{ kind: "note", text: expect.stringMatching(/: drawn\.$/) }]);
    state = recordDoubleEliminationResult(state, unbeatenFinal.id, 0);
    const view = viewOf(state);
    const places = finishingPlaces(view)!;
    const runnerUp = state.matches.find((match) => match.id === unbeatenFinal.id)!.slots[1];
    expect(places.places.filter((place) => place.label === "Runner-up")).toEqual([{ label: "Runner-up", player: { index: runnerUp as number, name: view.players[runnerUp as number].name }, tied: false }]);
    const thirds = places.places.filter((place) => place.label === "3rd");
    expect(thirds).toHaveLength(2);
    expect(thirds.map((place) => ({ index: place.player.index, tied: place.tied }))).toEqual(semiPlayers.map((index) => ({ index, tied: true })));
    expect(places.places.some((place) => place.label === "4th")).toBe(false);
  });

  it("says an unbeaten champion is unbeaten", () => {
    const view = viewOf(playOut(build(4)));
    expect(finishingPlaces(view)!.line).toMatch(/^Unbeaten · won the final 7–3 against /);
  });

  it("reads the players box and summarises the draw", () => {
    expect(parsePlayerLines(" Ana \n\nBen\n  \nCy")).toEqual(["Ana", "Ben", "Cy"]);
    expect(duplicateName(["Ana", "ben", "BEN"])).toBe("BEN");
    expect(duplicateName(["Ana", "Ben"])).toBeNull();
  });
});

describe("lucky-loser match display", () => {
  const buildLucky = (): DoubleEliminationState => build(8, true);

  it("shows a placeholder group last until two players are out", () => {
    const view = viewOf(build(8, true));
    const groups = roundGroups(view);
    const last = groups[groups.length - 1];
    expect(last).toMatchObject({ key: "LL", code: "LL", name: "Lucky loser" });
    expect(last.matches).toHaveLength(1);
    expect(last.matches[0].status).toBe("waiting");
    expect(matchRows(last.matches[0], view, slotSources(view.matches))).toEqual([{ kind: "note", text: "First two players knocked out" }]);
    expect(view.readyMatches).not.toContain("LL");
    expect(luckyLoserMatchView(viewOf(build(8, false)))).toBeNull();
  });

  it("keeps it out of the played count, the places and the loss markers", () => {
    const view = viewOf(playOut(buildLucky(), (id) => (id === "F" ? 1 : 0)));
    const ll = view.matches.find((m) => m.id === "LL")!;
    expect(ll.status).toBe("done");
    expect(playedSummary(view)).toEqual({ played: 15, total: 15, luckyLoserPlayed: true });
    expect(view.luckyLoserWinner).toEqual(ll.players[0]);
    const plain = viewOf(playOut(build(8), (id) => (id === "F" ? 1 : 0)));
    expect(finishingPlaces(view)).toEqual(finishingPlaces(plain));
    const rows = matchRows(ll, view, slotSources(view.matches));
    expect(rows.every((r) => r.kind === "player" && r.after === null)).toBe(true);
    expect(lossesGoingIn(ll, 0)).toBe(2);
    expect(roundGroups(view).map((g) => g.key).slice(-3)).toEqual(["F", "R", "LL"]);
  });
});
