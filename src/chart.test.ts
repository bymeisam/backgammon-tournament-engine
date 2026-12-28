import { describe, expect, it } from "vitest";
import { tournamentChart, type TournamentChartSection } from "./chart";
import { CHART_SIZES } from "./chartLayout";
import { buildDoubleElimination, doubleEliminationEntryArrow, recordDoubleEliminationLuckyLoserResult, recordDoubleEliminationMove, recordDoubleEliminationResult, doubleEliminationMoveAllowed } from "./doubleElimination.engine";

function completeSixPlayerFinal(finalWinnerSide: 0 | 1) {
  let state = buildDoubleElimination([0, 1, 2, 3, 4, 5]);
  while (state.matches.find((match) => match.id === "F")?.status !== "ready") {
    const ready = state.matches.find((match) => match.status === "ready");
    if (!ready) throw new Error("Six-player tournament stalled before the final");
    state = recordDoubleEliminationResult(state, ready.id, 0);
  }
  return recordDoubleEliminationResult(state, "F", finalWinnerSide);
}

/** Pairs of drawn boxes that overlap inside one column of a chart section (#423). */
function columnOverlaps(sections: TournamentChartSection[]): string[] {
  const found: string[] = [];
  for (const section of sections) {
    const byColumn = new Map<number, { id: string; y: number; bottom: number }[]>();
    for (const box of section.boxes) {
      const place = section.layout.boxes[box.id];
      byColumn.set(place.column, [...(byColumn.get(place.column) ?? []), { id: box.id, y: place.y, bottom: place.y + place.height }]);
    }
    for (const column of byColumn.values()) {
      column.sort((a, b) => a.y - b.y);
      for (let i = 1; i < column.length; i++) if (column[i].y < column[i - 1].bottom) found.push(`${section.title}: ${column[i - 1].id}/${column[i].id}`);
    }
  }
  return found;
}

describe("vanilla tournament lab chart", () => {
  it("shows lucky loser players by elimination order and its saved match length", () => {
    const names = ["Ana", "Ben", "Camila", "Darius", "Elena", "Finn", "Grace", "Hugo"];
    let state = buildDoubleElimination(names.map((_, index) => index));
    const waiting = tournamentChart(state, names)[2];
    expect(waiting.title).toBe("Lucky loser");
    expect(waiting.boxes[0].labels).toEqual(["1st out", "2nd out"]);
    while (state.luckyLoserFirstOut == null) {
      const next = state.matches.find((match) => match.status === "ready" && match.id !== "LL");
      if (!next) throw new Error("The fixture could not eliminate its first player.");
      state = recordDoubleEliminationResult(state, next.id, 0);
    }
    const firstOut = tournamentChart(state, names)[2].boxes[0];
    expect(firstOut.match.status).toBe("waiting");
    expect(firstOut.names).toEqual([names[state.luckyLoserFirstOut], null]);
    expect(firstOut.labels).toEqual([names[state.luckyLoserFirstOut], "2nd out"]);
    for (let guard = 0; state.matches.find((match) => match.id === "LL")?.status !== "luckyReady" && guard < 100; guard++) {
      const next = state.matches.find((match) => match.status === "ready" && match.id !== "LL");
      if (!next) break;
      state = recordDoubleEliminationResult(state, next.id, 0);
    }
    const ready = tournamentChart(state, names)[2];
    expect(ready.boxes[0].names.every(Boolean)).toBe(true);
    state = recordDoubleEliminationLuckyLoserResult(state, 0, 7);
    expect(tournamentChart(state, names)[2].boxes[0].caption).toBe("7-point match");
  });

  it("omits the lucky loser section when the setting is off", () => {
    const state = { ...buildDoubleElimination([0, 1, 2, 3]), luckyLoserEnabled: false };
    expect(tournamentChart(state, ["Ana", "Ben", "Camila", "Darius"]).map((section) => section.title)).not.toContain("Lucky loser");
  });

  it.each([2, 4, 5, 8])("labels only the final unbeaten match for %i players", (count) => {
    const names = Array.from({ length: count }, (_, index) => `Player ${index + 1}`);
    const [winners] = tournamentChart(buildDoubleElimination(names.map((_, index) => index)), names);
    const captions = winners.boxes.filter((box) => box.caption === "Unbeaten final");

    if (count === 2) {
      expect(captions).toHaveLength(0);
      return;
    }
    const highestRound = Math.max(...winners.boxes.filter((box) => box.match.bracket === "winners").map((box) => box.match.round));
    const expected = winners.boxes.filter((box) => box.match.bracket === "winners" && box.match.round === highestRound);
    expect(expected).toHaveLength(1);
    expect(captions.map((box) => box.id)).toEqual([expected[0].id]);
  });

  it("marks moved one-loss boxes", () => {
    let state = buildDoubleElimination([0, 1, 2, 3, 4, 5, 6, 7]);
    for (const match of state.matches.filter((m) => m.bracket === "winners" && m.round === 1 && m.status === "ready")) state = recordDoubleEliminationResult(state, match.id, 0);
    for (const match of state.matches.filter((m) => m.bracket === "losers" && m.round === 1 && m.status === "ready")) state = recordDoubleEliminationResult(state, match.id, 0);
    for (const match of state.matches.filter((m) => m.bracket === "winners" && m.round === 2 && m.status === "ready")) state = recordDoubleEliminationResult(state, match.id, 0);
    // #427: only newcomers move, so swap the two W2 losers who dropped into L2 s1 (L2 s0 holds L1 winners).
    const open = state.matches.filter((m) => m.bracket === "losers" && m.round === 2 && typeof m.slots[1] === "number");
    expect(open).toHaveLength(2);
    state = recordDoubleEliminationMove(state, open[0].id, 1, open[1].id, 1);
    const [, losers] = tournamentChart(state, ["Ana", "Ben", "Camila", "Darius", "Elena", "Finn"]);
    expect(losers.boxes.filter((box) => box.moved).map((box) => box.id)).toEqual([open[0].id, open[1].id]);
  });

  it("moves incoming labels and connectors with a swapped player", () => {
    let state = buildDoubleElimination([0, 1, 2, 3, 4, 5]);
    for (const match of state.matches.filter((m) => m.bracket === "winners" && m.round === 1 && m.status === "ready")) state = recordDoubleEliminationResult(state, match.id, 0);
    const open = state.matches.filter((m) => m.bracket === "losers" && m.round === 2 && m.status === "waiting" && typeof m.slots[0] === "number");
    const [a, b] = open;
    const aSource = state.sources.find((source) => source.matchId === a.id && source.side === 0)!;
    const bSource = state.sources.find((source) => source.matchId === b.id && source.side === 0)!;
    const aEntry = doubleEliminationEntryArrow(state.matches, state.sources, a.id, 0);
    const bEntry = doubleEliminationEntryArrow(state.matches, state.sources, b.id, 0);
    const before = tournamentChart(state, Array.from({ length: 8 }, (_, index) => `Player ${index + 1}`))[1];
    state = recordDoubleEliminationMove(state, a.id, 0, b.id, 0);
    const [, chart] = tournamentChart(state, Array.from({ length: 8 }, (_, index) => `Player ${index + 1}`));
    // #427: both players came through a hidden L1 bye box. The L1 winner arrows (the fork) stay put;
    // the two drop-down arrows behind the seats swap instead, and the connectors are unchanged.
    expect(state.sources.find((source) => source.matchId === a.id && source.side === 0)).toEqual(aSource);
    expect(state.sources.find((source) => source.matchId === b.id && source.side === 0)).toEqual(bSource);
    expect(doubleEliminationEntryArrow(state.matches, state.sources, a.id, 0)).toEqual(bEntry);
    expect(doubleEliminationEntryArrow(state.matches, state.sources, b.id, 0)).toEqual(aEntry);
    expect(chart.layout.connectors).toEqual(before.layout.connectors);
    expect(chart.boxes.find((box) => box.id === a.id)?.names[0]).toBe(`Player ${(b.slots[0] as number) + 1}`);
    expect(chart.boxes.find((box) => box.id === b.id)?.names[0]).toBe(`Player ${(a.slots[0] as number) + 1}`);
  });

  it("updates a waiting slot label and restores chart labels and lines on undo", () => {
    let state = buildDoubleElimination(Array.from({ length: 11 }, (_, index) => index));
    for (const match of state.matches.filter((m) => m.bracket === "winners" && m.round === 1 && m.status === "ready")) state = recordDoubleEliminationResult(state, match.id, 0);
    let move: { a: string; sideA: 0 | 1; b: string; sideB: 0 | 1 } | undefined;
    for (const a of state.matches.filter((m) => m.bracket === "losers")) for (const sideA of [0, 1] as const) {
      if (typeof a.slots[sideA] !== "number") continue;
      for (const b of state.matches.filter((m) => m.bracket === "losers" && m.id !== a.id)) for (const sideB of [0, 1] as const) {
        if (b.slots[sideB] !== null || !state.sources.some((source) => source.matchId === b.id && source.side === sideB) || !doubleEliminationMoveAllowed(state, a.id, sideA, b.id, sideB)) continue;
        move = { a: a.id, sideA, b: b.id, sideB };
        break;
      }
      if (move) break;
    }
    expect(move).toBeDefined();
    const names = Array.from({ length: 11 }, (_, index) => `Player ${index + 1}`);
    const beforeChart = tournamentChart(state, names);
    const before = beforeChart.flatMap((section) => section.boxes);
    const targetEntry = doubleEliminationEntryArrow(state.matches, state.sources, move!.b, move!.sideB);
    state = recordDoubleEliminationMove(state, move!.a, move!.sideA, move!.b, move!.sideB);
    const afterChart = tournamentChart(state, names);
    const after = afterChart.flatMap((section) => section.boxes);
    expect(after.find((box) => box.id === move!.b)?.names[move!.sideB]).toBe(names[before.find((box) => box.id === move!.a)!.match.slots[move!.sideA] as number]);
    expect(after.find((box) => box.id === move!.a)?.labels[move!.sideA]).not.toBe("to be decided");
    // #427: the target's drop-down arrow now feeds the moved seat (through a hidden bye box if the player came through one).
    expect(doubleEliminationEntryArrow(state.matches, state.sources, move!.a, move!.sideA)).toEqual(targetEntry);
    // § 8: no Undo move; a swap back is another move and restores the chart.
    state = recordDoubleEliminationMove(state, move!.a, move!.sideA, move!.b, move!.sideB);
    const undone = tournamentChart(state, names).flatMap((section) => section.boxes);
    expect(undone.map((box) => [box.id, box.labels, box.names])).toEqual(before.map((box) => [box.id, box.labels, box.names]));
    expect(tournamentChart(state, names).map((section) => section.layout.connectors)).toEqual(beforeChart.map((section) => section.layout.connectors));
  });
  for (const count of [4, 6, 11, 21]) {
    it(`maps the ${count}-player engine into both chart sections`, () => {
      const names = Array.from({ length: count }, (_, index) => `Player ${index + 1}`);
      const state = buildDoubleElimination(names.map((_, index) => index));
      const [winners, losers] = tournamentChart(state, names);

      expect(winners.title).toBe("No losses yet, then the final");
      expect(losers.title).toBe("One loss");
      expect(winners.boxes.map((box) => box.match?.id)).toContain("F");
      expect(winners.boxes.map((box) => box.match?.id)).toContain("R");
      if ([6, 11, 21].includes(count)) {
        expect(winners.boxes.filter((box) => box.match.status === "bye").every((box) => box.match.bracket === "winners" && box.match.round === 1)).toBe(true);
        expect(losers.boxes.every((box) => box.match?.status !== "bye")).toBe(true);
      }
      for (const box of winners.boxes.filter((candidate) => candidate.match?.bracket === "winners" && candidate.match.round === 2)) {
        ([0, 1] as const).forEach((side) => {
          const source = state.matches.find((candidate) => candidate.winnerTo?.matchId === box.id && candidate.winnerTo.side === side);
          const expectedBye = source?.round === 1 && source.status === "bye";
          expect(box.byePlayers[side]).toBe(Boolean(expectedBye));
          if (expectedBye) expect(box.names[side]).toBe(names[source!.slots[source!.winnerSide!] as number]);
        });
      }
      expect(losers.boxes.every((box) => !box.match.slots.includes("bye"))).toBe(true);
      const numbered = [...winners.boxes, ...losers.boxes].map((box) => box.number).filter((number) => number > 0);
      expect(new Set(numbered).size).toBe(numbered.length);
      expect([...winners.boxes, ...losers.boxes].flatMap((box) => box.labels).some((label) => label.includes("?"))).toBe(false);
      if (count === 21) {
        expect(winners.layout.height).toBeLessThan(1300);
        expect(losers.layout.height).toBeLessThan(850);
        const target = losers.boxes.find((box) => box.match?.id === "L2-1");
        expect(target?.labels).toEqual(["loser of Player 16 vs Player 17", "loser of Player 8 vs Player 9"]);
      }
      for (const box of losers.boxes) {
        ([0, 1] as const).forEach((side) => {
          if (typeof box.match.slots[side] === "number") return;
          const source = state.matches.find((match) => match.loserTo?.matchId === box.id && match.loserTo.side === side);
          if (source?.bracket === "winners" && source.status !== "bye") {
            expect(box.labels[side]).toMatch(/^loser of /);
            const sourcePlayers = source.slots.map((slot) => typeof slot === "number" ? names[slot] : null).filter((name): name is string => name !== null);
            if (sourcePlayers.length === 2) expect(box.labels[side]).toBe(`loser of ${sourcePlayers.join(" vs ")}`);
          }
        });
      }
      for (const box of [...winners.boxes, ...losers.boxes]) {
        expect(box.labels).toHaveLength(2);
      }
    });
  }

  it("keeps one-loss boxes apart after a move hands a feeder to a box in another column (#423)", () => {
    const names = Array.from({ length: 8 }, (_, index) => `Player ${index + 1}`);
    let state = buildDoubleElimination(names.map((_, index) => index));
    for (const id of ["W1-1", "W1-2", "W1-3", "L1-1"]) state = recordDoubleEliminationResult(state, id, 0);
    const before = (sizes: typeof CHART_SIZES.phone | typeof CHART_SIZES.wide) => tournamentChart(state, names, sizes)[1].layout.boxes;
    expect([before(CHART_SIZES.phone)["L1-1"].y, before(CHART_SIZES.phone)["L1-2"].y]).toEqual([6, 108]);
    const unmoved = { phone: before(CHART_SIZES.phone)["L1-2"].y, wide: before(CHART_SIZES.wide)["L1-2"].y };
    // #427: L1-2 s0 (W1-3's loser) moves into the empty L2-1 s1, which waits for W2-2's loser.
    state = recordDoubleEliminationMove(state, "L1-2", 0, "L2-1", 1);
    // The two drop-down arrows swap: L1-2 s0 is now fed by W2-2, a round-two match. No winner arrow moves.
    expect(state.sources.find((source) => source.matchId === "L1-2" && source.side === 0)).toMatchObject({ sourceMatchId: "W2-2", take: "loser" });
    expect(state.sources.find((source) => source.matchId === "L2-1" && source.side === 0)).toMatchObject({ sourceMatchId: "L1-1", take: "winner" });
    for (const sizes of [CHART_SIZES.phone, CHART_SIZES.wide]) {
      const chart = tournamentChart(state, names, sizes);
      expect(columnOverlaps(chart)).toEqual([]);
      // L1-2 stays where it was before the move, stacked under L1-1.
      expect(chart[1].layout.boxes["L1-2"].y).toBe(sizes === CHART_SIZES.phone ? unmoved.phone : unmoved.wide);
      expect(chart[1].layout.connectors.some((connector) => connector.fromId === "L1-1" && connector.toId === "L1-2")).toBe(false);
    }
  });

  it.each([7, 8, 11, 14, 15])("never overlaps boxes in a column after any allowed one-loss move (%i players)", (count) => {
    const names = Array.from({ length: count }, (_, index) => `Player ${index + 1}`);
    let state = buildDoubleElimination(names.map((_, index) => index));
    for (const match of state.matches.filter((m) => m.bracket === "winners" && m.round === 1 && m.status === "ready")) state = recordDoubleEliminationResult(state, match.id, 0);
    expect(columnOverlaps(tournamentChart(state, names))).toEqual([]);
    const losers = state.matches.filter((m) => m.bracket === "losers");
    let tried = 0;
    for (const a of losers) for (const sideA of [0, 1] as const) for (const b of losers) for (const sideB of [0, 1] as const) {
      if (a.id === b.id || !doubleEliminationMoveAllowed(state, a.id, sideA, b.id, sideB)) continue;
      tried++;
      const moved = recordDoubleEliminationMove(state, a.id, sideA, b.id, sideB);
      for (const sizes of [CHART_SIZES.phone, CHART_SIZES.wide]) expect(columnOverlaps(tournamentChart(moved, names, sizes))).toEqual([]);
    }
    expect(tried).toBeGreaterThan(0);
  });

  it("hides opening bye boxes by default and shows them at full height while editing the draw", () => {
    const names = ["Ana", "Ben", "Camila", "Darius", "Elena", "Finn"];
    const state = buildDoubleElimination(names.map((_, index) => index));
    const [winners] = tournamentChart(state, names);
    expect(winners.boxes.some((box) => box.id === "W1-1" && box.match.status === "bye")).toBe(false);
    expect(winners.boxes.some((box) => box.match?.id === "W2-1")).toBe(true);
    expect(winners.layout.boxes["W1-1"]).toBeDefined();
    const [movingWinners] = tournamentChart(state, names, CHART_SIZES.phone, true);
    expect(movingWinners.boxes.some((box) => box.id === "W1-1")).toBe(true);
    expect(movingWinners.layout.boxes["W1-1"].height).toBe(2 * CHART_SIZES.phone.rowHeight);
  });

  it("keeps the round-two bye marker after that match is played", () => {
    const names = ["Ana", "Ben", "Camila", "Darius", "Elena", "Finn"];
    let state = buildDoubleElimination(names.map((_, index) => index));
    state = recordDoubleEliminationResult(state, "W1-2", 0);
    state = recordDoubleEliminationResult(state, "W1-4", 0);
    expect(state.matches.find((match) => match.id === "W2-1")?.status).toBe("ready");
    state = recordDoubleEliminationResult(state, "W2-1", 0);
    const [winners] = tournamentChart(state, names);

    expect(winners.boxes.find((box) => box.id === "W2-1")?.byePlayers).toEqual([true, false]);
  });

  it("hides the reset after the winners-bracket champion wins the final", () => {
    const state = completeSixPlayerFinal(0);
    const [winners] = tournamentChart(state, ["Ana", "Ben", "Camila", "Darius", "Elena", "Finn"]);

    expect(state.matches.find((match) => match.id === "R")?.status).toBe("waiting");
    expect(winners.boxes.some((box) => box.match?.id === "R")).toBe(false);
  });

  it("shows a ready reset with both finalists when the one-loss champion wins the final", () => {
    const state = completeSixPlayerFinal(1);
    const names = ["Ana", "Ben", "Camila", "Darius", "Elena", "Finn"];
    const [winners] = tournamentChart(state, names);
    const reset = winners.boxes.find((box) => box.match?.id === "R");
    const resetMatch = state.matches.find((match) => match.id === "R")!;

    expect(state.matches.find((match) => match.id === "R")?.status).toBe("ready");
    expect(reset?.names).toEqual(resetMatch.slots.map((player) => names[player as number]));
    expect(reset?.names.every((name) => name !== null)).toBe(true);

    const finished = recordDoubleEliminationResult(state, "R", 0);
    const [finishedWinners] = tournamentChart(finished, names);
    expect(finishedWinners.boxes.find((box) => box.match?.id === "R")?.match?.status).toBe("done");
  });
});
