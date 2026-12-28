import { describe, expect, it } from "vitest";
import { buildTournamentReport, byLossesEmptyText, byLossesSections, outRows, resultRows, whatsOnSections } from "./flowText";
import { doubleEliminationDisplayView } from "./stateView";
import { playedSummary } from "./display";
import {
  buildDoubleElimination,
  isOneLossFinal,
  isOneLossSemi,
  recordDoubleEliminationLuckyLoserResult,
  recordDoubleEliminationMove,
  recordDoubleEliminationResult,
  replayDoubleElimination,
  type DoubleEliminationState,
} from "./doubleElimination.engine";

function namesFor(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `Player ${index + 1}`);
}

function playUntil(state: DoubleEliminationState, predicate: (state: DoubleEliminationState) => boolean): DoubleEliminationState {
  let current = state;
  for (let guard = 0; !predicate(current) && guard < 300; guard++) {
    const next = current.matches.find((match) => match.status === "ready");
    if (!next) throw new Error("The requested tournament stage did not become ready");
    current = recordDoubleEliminationResult(current, next.id, 0) as DoubleEliminationState;
  }
  if (!predicate(current)) throw new Error("The requested tournament stage exceeded its replay guard");
  return current;
}

function playAll(state: DoubleEliminationState): DoubleEliminationState {
  let current = state;
  while (current.matches.some((match) => match.status === "ready")) {
    const next = current.matches.find((match) => match.status === "ready")!;
    current = recordDoubleEliminationResult(current, next.id, 0) as DoubleEliminationState;
  }
  return current;
}

function assertMatchesToPlay(state: DoubleEliminationState, view: ReturnType<typeof doubleEliminationDisplayView>) {
  expect(playedSummary(view).total).toBe(state.matches.filter((match) => match.bracket !== "luckyLoser" && match.status !== "bye" && match.status !== "skipped" && !(match.bracket === "reset" && match.status === "waiting")).length);
  expect(view.readyMatches).toEqual(view.matches.filter((match) => match.status === "ready").map((match) => match.id));
}

describe("doubleEliminationDisplayView", () => {
  it("supplies the lab's seven-point default lengths for both sides", () => {
    const view = doubleEliminationDisplayView(buildDoubleElimination([0, 1, 2, 3]), ["Ana", "Ben", "Cam", "Dee"]);
    expect(view.tournament.matchLength).toBe(7);
    expect(view.tournament.losersMatchLength).toBe(7);
  });

  it.each([3, 5, 8, 16])("adapts part-played and finished %i-player events", (count) => {
    const names = namesFor(count);
    const seed = names.map((_, index) => index);
    let state = buildDoubleElimination(seed);
    const firstReady = state.matches.find((match) => match.status === "ready")!;
    state = recordDoubleEliminationResult(state, firstReady.id, 0) as DoubleEliminationState;
    const partialView = doubleEliminationDisplayView(state, names);
    expect(partialView.tournament.status).toBe("running");
    expect(partialView.champion).toBeNull();
    expect(partialView.standings.length).toBeLessThan(count);
    assertMatchesToPlay(state, partialView);

    state = playAll(state);
    const view = doubleEliminationDisplayView(state, names);
    const rows = resultRows(view);
    const report = buildTournamentReport(view);
    expect(view.tournament.status).toBe("finished");
    expect(view.champion?.name).toBeTruthy();
    expect(view.standings.find((standing) => standing.place === 1)?.player).toBe(view.champion?.index);
    expect(view.standings).toHaveLength(count);
    expect(rows).toHaveLength(state.results.length);
    expect(rows.every((row) => row.match.seq !== null && row.match.players.every((player) => player !== null))).toBe(true);
    expect(report).toHaveLength(count);
    expect(report.flatMap((section) => section.lines)).toHaveLength(state.results.length * 2);
    expect(report.map((section) => section.placeLabel)).toEqual(view.standings.map((standing) => {
      const tied = view.standings.filter((row) => row.place === standing.place).length > 1;
      return `${tied ? "Joint " : ""}${standing.place}${standing.place % 100 >= 11 && standing.place % 100 <= 13 ? "th" : standing.place % 10 === 1 ? "st" : standing.place % 10 === 2 ? "nd" : standing.place % 10 === 3 ? "rd" : "th"}`;
    }));
    expect(report.map((section) => section.tag?.kind)).toEqual(view.standings.map((standing) => {
      const tied = view.standings.filter((row) => row.place === standing.place).length > 1;
      return standing.place === 1 ? tied ? "jointFirstPlace" : "firstPlace"
        : standing.place === 2 ? "secondPlace"
          : standing.place === 3 ? "thirdPlace"
            : tied ? "jointOtherPlace" : "otherPlace";
    }));
    expect(report.map((section) => view.standings.find((standing) => standing.player === section.player.index)?.place)).toEqual([...view.standings].sort((a, b) => a.place - b.place).map((standing) => standing.place));
    expect(rows.some((row) => row.outPlayers.length > 0)).toBe(true);
    expect(playedSummary(view).total).toBeGreaterThanOrEqual(rows.length);
    assertMatchesToPlay(state, view);
  });

  it("adapts each early-stop choice with the skipped rows out of ready matches", () => {
    const seed = namesFor(8).map((_, index) => index);
    const names = namesFor(8);
    const beforeFinal = playUntil(buildDoubleElimination(seed), (state) => state.matches.some((match) => match.id === "F" && match.status === "ready"));
    const finalOnly = replayDoubleElimination(seed, beforeFinal.results, [], true);
    const finalView = doubleEliminationDisplayView(finalOnly, names);
    expect(finalView.matches.find((match) => match.id === "F")?.status).toBe("skipped");
    expect(finalView.readyMatches).not.toContain("F");
    expect(finalView.champion).not.toBeNull();
    assertMatchesToPlay(finalOnly, finalView);

    let afterWinners = buildDoubleElimination(seed);
    while (afterWinners.matches.some((match) => match.bracket === "winners" && match.status === "ready")) {
      const match = afterWinners.matches.find((candidate) => candidate.bracket === "winners" && candidate.status === "ready")!;
      afterWinners = recordDoubleEliminationResult(afterWinners, match.id, 0) as DoubleEliminationState;
    }
    const oneLossFinalId = afterWinners.matches.find(isOneLossFinal)?.id;
    const oneLossFinalSkipped = replayDoubleElimination(seed, afterWinners.results, [], false, true);
    const skippedFinalOnlyState = playAll(oneLossFinalSkipped);
    const finalSkippedView = doubleEliminationDisplayView(skippedFinalOnlyState, names);
    expect(finalSkippedView.matches.find((match) => match.id === oneLossFinalId)?.status).toBe("skipped");
    expect(finalSkippedView.readyMatches).not.toContain(oneLossFinalId);
    expect(finalSkippedView.standings.some((row) => row.place === 3)).toBe(true);
    assertMatchesToPlay(skippedFinalOnlyState, finalSkippedView);

    const semiSkipped = playAll(replayDoubleElimination(seed, [], [], false, false, true));
    const semi = semiSkipped.matches.find((match) => isOneLossSemi(semiSkipped, match))!;
    const semiView = doubleEliminationDisplayView(semiSkipped, names);
    expect(semiView.matches.find((match) => match.id === semi.id)?.status).toBe("skipped");
    expect(semiView.readyMatches).not.toContain(semi.id);
    expect(semiView.standings.filter((row) => row.place === 3)).toHaveLength(2);
    expect(semiView.champion).not.toBeNull();
    assertMatchesToPlay(semiSkipped, semiView);
  });

  it("uses the engine's lucky-loser pair and carries its played match length", () => {
    const names = namesFor(8);
    const seed = names.map((_, index) => index);
    const ready = playUntil(buildDoubleElimination(seed), (state) => state.matches.find((match) => match.id === "LL")?.status === "luckyReady");
    const readyView = doubleEliminationDisplayView(ready, names);
    const enginePair = ready.matches.find((match) => match.id === "LL")!.slots;
    expect(readyView.matches.find((match) => match.bracket === "luckyLoser")?.players.map((player) => player && player !== "bye" ? player.index : null)).toEqual(enginePair);
    expect(readyView.readyMatches).toContain("LL");
    expect(readyView.tournament.luckyLoser).toBe(true);

    const played = recordDoubleEliminationLuckyLoserResult(ready, 1, 7) as DoubleEliminationState;
    const playedView = doubleEliminationDisplayView(played, names);
    expect(playedView.tournament.luckyLoserMatchLength).toBe(7);
    expect(playedView.luckyLoserWinner?.index).toBe(played.matches.find((match) => match.id === "LL")!.slots[1]);

    const disabled = replayDoubleElimination(seed, [], [], false, false, false, false);
    const disabledView = doubleEliminationDisplayView(disabled, names);
    expect(disabledView.tournament.luckyLoser).toBe(false);
    expect(disabledView.stageFinals.luckyLoser).toBeNull();
    expect(disabledView.matches.some((match) => match.bracket === "luckyLoser")).toBe(false);
  });

  it("describes the engine's lucky-loser queue with zero, one and two players out", () => {
    const names = namesFor(8);
    const seed = names.map((_, index) => index);
    const noneOut = doubleEliminationDisplayView(buildDoubleElimination(seed), names);
    expect(byLossesEmptyText("luckyLoser", noneOut)).toContain("Nobody is out yet");

    const oneOutState = playUntil(buildDoubleElimination(seed), (state) => state.luckyLoserFirstOut !== null && state.luckyLoserFirstOut !== undefined);
    const oneOutView = doubleEliminationDisplayView(oneOutState, names);
    const firstOut = oneOutState.luckyLoserFirstOut!;
    expect(byLossesEmptyText("luckyLoser", oneOutView)).toBe(`${names[firstOut]} plays the next player knocked out.`);
    expect(outRows(oneOutView).some((row) => row.player.index === firstOut && row.badge === "Lucky loser")).toBe(true);

    const twoOutState = playUntil(oneOutState, (state) => state.matches.find((match) => match.id === "LL")?.status === "luckyReady");
    const twoOutView = doubleEliminationDisplayView(twoOutState, names);
    expect(byLossesSections(twoOutView).luckyLoser).toHaveLength(1);
    expect(byLossesSections(twoOutView).luckyLoser[0].slots.filter((slot) => slot.kind === "player")).toHaveLength(2);
  });

  it("shows Out places last-place-first for each early stop and a normal finish", () => {
    const names = namesFor(8);
    const seed = names.map((_, index) => index);
    const beforeFinal = playUntil(buildDoubleElimination(seed), (state) => state.matches.some((match) => match.id === "F" && match.status === "ready"));
    let afterWinners = buildDoubleElimination(seed);
    while (afterWinners.matches.some((match) => match.bracket === "winners" && match.status === "ready")) {
      const next = afterWinners.matches.find((match) => match.bracket === "winners" && match.status === "ready")!;
      afterWinners = recordDoubleEliminationResult(afterWinners, next.id, 0) as DoubleEliminationState;
    }
    const states = [
      replayDoubleElimination(seed, beforeFinal.results, [], true),
      playAll(replayDoubleElimination(seed, afterWinners.results, [], false, true)),
      playAll(replayDoubleElimination(seed, [], [], false, false, true)),
      playAll(buildDoubleElimination(seed)),
    ];
    for (const state of states) {
      const view = doubleEliminationDisplayView(state, names);
      const rows = outRows(view);
      const actualPlaces = rows.map((row) => view.standings.find((standing) => standing.player === row.player.index)!.place);
      expect(actualPlaces).toEqual([...actualPlaces].sort((a, b) => b - a));
      expect(rows.every((row) => row.placeLabel !== undefined)).toBe(true);
      for (const row of rows) {
        const place = view.standings.find((standing) => standing.player === row.player.index)!.place;
        const tied = view.standings.filter((standing) => standing.place === place).length > 1;
        expect(row.placeLabel).toBe(`${tied ? "Joint " : ""}${place}${place % 100 >= 11 && place % 100 <= 13 ? "th" : place % 10 === 1 ? "st" : place % 10 === 2 ? "nd" : place % 10 === 3 ? "rd" : "th"}`);
      }
    }
    const semiRows = outRows(doubleEliminationDisplayView(states[2], names));
    expect(semiRows.filter((row) => row.placeLabel === "Joint 3rd")).toHaveLength(2);
    const semiReport = buildTournamentReport(doubleEliminationDisplayView(states[2], names));
    expect(semiReport.filter((row) => row.placeLabel === "Joint 3rd")).toHaveLength(2);
  });

  it("keeps a five-player byed event's live sections coherent partway through", () => {
    const seed = namesFor(5).map((_, index) => index);
    const initial = buildDoubleElimination(seed);
    expect(initial.matches.some((match) => match.status === "bye")).toBe(true);
    const nextReady = initial.matches.find((match) => match.status === "ready")!;
    const state = recordDoubleEliminationResult(initial, nextReady.id, 0) as DoubleEliminationState;
    const view = doubleEliminationDisplayView(state, namesFor(5));
    const whatsOn = whatsOnSections(view);
    expect(whatsOn.playingNow.length + whatsOn.waiting.length).toBeGreaterThan(0);
    expect([...whatsOn.playingNow, ...whatsOn.waiting].every((row) => row.match === null || row.match.status !== "bye")).toBe(true);
  });

  it.each([5, 8, 16])("keeps What's on and By losses rows valid through a %i-player event", (count) => {
    const names = namesFor(count);
    const seed = names.map((_, index) => index);
    const states = [
      buildDoubleElimination(seed),
      playUntil(buildDoubleElimination(seed), (state) => state.results.length >= Math.floor(count / 2)),
      playUntil(buildDoubleElimination(seed), (state) => state.matches.some((match) => match.bracket === "luckyLoser" && match.status === "luckyReady")),
      playUntil(buildDoubleElimination(seed), (state) => state.matches.some((match) => match.bracket === "final" && match.status === "ready")),
      playAll(buildDoubleElimination(seed)),
    ];
    for (const state of states) {
      const view = doubleEliminationDisplayView(state, names);
      const whatsOn = whatsOnSections(view);
      const byLosses = byLossesSections(view);
      for (const rows of [whatsOn.playingNow, whatsOn.waiting, byLosses.noLosses, byLosses.oneLoss, byLosses.luckyLoser]) {
        const keys = rows.map((row) => row.key);
        expect(new Set(keys).size).toBe(keys.length);
        expect(rows.every((row) => row.match === null || !["done", "skipped", "bye"].includes(row.match.status))).toBe(true);
        expect(rows.every((row) => row.slots.every((slot) => slot.kind !== "pending" || slot.text !== "?"))).toBe(true);
      }
    }
  });

  it("does not put early-stop semifinals or the final loser in live or lucky-loser rows", () => {
    const names = namesFor(8);
    const seed = names.map((_, index) => index);
    const state = playAll(replayDoubleElimination(seed, [], [], false, false, true, true));
    const view = doubleEliminationDisplayView(state, names);
    const live = [...whatsOnSections(view).playingNow, ...whatsOnSections(view).waiting, ...byLossesSections(view).noLosses, ...byLossesSections(view).oneLoss, ...byLossesSections(view).luckyLoser];
    expect(live.some((row) => row.match?.status === "skipped")).toBe(false);
    const final = state.matches.find((match) => match.bracket === "final")!;
    const finalLoser = final.slots[(final.winnerSide === 0 ? 1 : 0) as 0 | 1];
    expect(outRows(view).some((row) => row.player.index === finalLoser && row.badge === "Lucky loser")).toBe(false);
  });

  it("shows a moved one-loss player in its new place in the shared display view", () => {
    const state = playUntil(buildDoubleElimination(namesFor(8).map((_, index) => index)), (current) => {
      const losers = current.matches.filter((match) => match.bracket === "losers" && ["ready", "waiting"].includes(match.status));
      return losers.length > 1 && losers.some((match) => typeof match.slots[0] === "number" || typeof match.slots[1] === "number");
    });
    let moved: DoubleEliminationState | null = null;
    for (const a of state.matches.filter((match) => match.bracket === "losers")) {
      for (const sideA of [0, 1] as const) {
        for (const b of state.matches.filter((match) => match.bracket === "losers" && match.id !== a.id)) {
          for (const sideB of [0, 1] as const) {
            try { moved = recordDoubleEliminationMove(state, a.id, sideA, b.id, sideB); break; } catch { /* try another engine-approved destination */ }
          }
          if (moved) break;
        }
        if (moved) break;
      }
      if (moved) break;
    }
    expect(moved).not.toBeNull();
    const view = doubleEliminationDisplayView(moved!, namesFor(8));
    expect(view.matches.find((match) => match.id === moved!.moves![0].matchBId)?.players[moved!.moves![0].sideB]).not.toBeNull();
  });
});
