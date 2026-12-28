import { describe, expect, it } from "vitest";
import { buildDoubleElimination, recordDoubleEliminationResult, type DoubleEliminationState } from "./doubleElimination.engine";
import {
  CHART_PADDING,
  CHART_SIZES,
  chartLayout,
  noLossesColumns,
  oneLossColumns,
  oneLossMatches,
  stripLayout,
  type ChartBoxSpec,
  type ChartLayout,
} from "./chartLayout";
import { isByeMatchHidden, slotSources } from "./display";
import { chartMatchNumbers, matchName, slotWording } from "./flowText";
import { testDisplayView } from "./testView";
import type { TournamentDisplayView } from "./types";

const NAMES = ["Reza", "Kaveh", "Mina", "Ali", "Sara", "Dariush", "Leila", "Babak", "Nazanin", "Omid", "Parisa", "Farhad"];
const S = CHART_SIZES.wide;
const RH = S.rowHeight;

function viewOf(state: DoubleEliminationState): TournamentDisplayView {
  return testDisplayView(state, NAMES);
}

function build(playerCount: number): DoubleEliminationState {
  return { ...buildDoubleElimination(Array.from({ length: playerCount }, (_, i) => i)), luckyLoserEnabled: false };
}

/** Plays ready matches (side 0 wins) until nothing remains. */
function playOut(state: DoubleEliminationState, limit = 100): DoubleEliminationState {
  let s = state;
  for (let i = 0; i < limit; i++) {
    const ready = s.matches.find((match) => match.status === "ready");
    if (!ready) break;
    s = recordDoubleEliminationResult(s, ready.id, 0, [7, 3]);
  }
  return s;
}

const mid = (layout: ChartLayout, id: string): number => layout.boxes[id].y + layout.boxes[id].height / 2;
const rowMid = (layout: ChartLayout, id: string, slot: 0 | 1): number => layout.boxes[id].y + RH * (slot + 0.5);
const kinds = (column: ChartBoxSpec[]): string => column.map((b) => (b.rows === 1 ? "B" : "R")).join("");

/** Every box with feeders sits where the rule says: one lines up, two are centred. */
function expectRule(columns: ChartBoxSpec[][], layout: ChartLayout): void {
  for (const box of columns.flat()) {
    const fed = box.feeders.map((f) => mid(layout, f.from) - RH * (f.slot + 0.5));
    if (fed.length === 0) continue;
    expect(layout.boxes[box.id].y, box.id).toBeCloseTo(fed.reduce((a, b) => a + b, 0) / fed.length);
  }
}

/** Fixed one-loss matches are centred between the centres of their feeder boxes. */
function expectCentered(columns: ChartBoxSpec[][], layout: ChartLayout): void {
  for (const box of columns.flat()) {
    if (box.feeders.length === 0) continue;
    const centers = box.feeders.map((feeder) => mid(layout, feeder.from));
    expect(mid(layout, box.id), box.id).toBeCloseTo(centers.reduce((sum, value) => sum + value, 0) / centers.length);
  }
}

describe("chartLayout (the routine)", () => {
  it("lines a one-feeder box up with its feeder and centres a two-feeder box", () => {
    const columns: ChartBoxSpec[][] = [
      [
        { id: "a", rows: 2, feeders: [], into: "c" },
        { id: "b", rows: 2, feeders: [], into: "c" },
      ],
      [{ id: "c", rows: 2, feeders: [{ from: "a", slot: 0 }, { from: "b", slot: 1 }], into: "d" }],
      [{ id: "d", rows: 2, feeders: [{ from: "c", slot: 1 }], into: null }],
    ];
    const layout = chartLayout(columns, S);
    // Two feeders: the box sits halfway between where each would line it up.
    expect(rowMid(layout, "c", 0) + rowMid(layout, "c", 1)).toBeCloseTo(mid(layout, "a") + mid(layout, "b"));
    // One feeder: the fed row (bottom) lines up with the feeder's middle.
    expect(rowMid(layout, "d", 1)).toBe(mid(layout, "c"));
    expect(layout.boxes.b.y - (layout.boxes.a.y + 2 * RH)).toBe(S.gap);
    expect(layout.boxes.c.x).toBe(S.boxWidth + S.columnGap);
    expect(layout.width).toBe(2 * (S.boxWidth + S.columnGap) + S.boxWidth + CHART_PADDING.right);
    expect(layout.connectors.find((c) => c.toId === "d")!.d).toBe(
      `M${layout.boxes.c.x + S.boxWidth} ${mid(layout, "c")}H${(layout.boxes.c.x + S.boxWidth + layout.boxes.d.x) / 2}V${rowMid(layout, "d", 1)}H${layout.boxes.d.x}`,
    );
  });

  it("starts a bye box's connector at its middle and keeps it close to its partner", () => {
    const columns: ChartBoxSpec[][] = [
      [
        { id: "bye", rows: 1, feeders: [], into: "m" },
        { id: "r", rows: 2, feeders: [], into: "m" },
      ],
      [{ id: "m", rows: 2, feeders: [{ from: "bye", slot: 0 }, { from: "r", slot: 1 }], into: null }],
    ];
    const layout = chartLayout(columns, CHART_SIZES.phone);
    const phoneRow = CHART_SIZES.phone.rowHeight;
    expect(layout.boxes.bye.height).toBe(phoneRow);
    expect(layout.boxes.r.y - (layout.boxes.bye.y + phoneRow)).toBe(CHART_SIZES.phone.pairGap);
    const byeLine = layout.connectors.find((c) => c.fromId === "bye")!;
    expect(byeLine.d.startsWith(`M${CHART_SIZES.phone.boxWidth} ${layout.boxes.bye.y + phoneRow / 2}H`)).toBe(true);
    expect(byeLine.d.endsWith(`V${layout.boxes.m.y + phoneRow / 2}H${layout.boxes.m.x}`)).toBe(true);
  });

  it("lays the strip out side by side with no connectors", () => {
    const strip = stripLayout(["R", "LL"], S);
    expect(strip.boxes.R.y).toBe(strip.boxes.LL.y);
    expect(strip.boxes.LL.x).toBe(S.boxWidth + S.columnGap);
    expect(strip.connectors).toEqual([]);
  });
});

describe("the no-losses side", () => {
  it("12 players: every name in column 1, bye boxes above their partners, then the Final", () => {
    const view = viewOf(build(12));
    const columns = noLossesColumns(view);
    expect(kinds(columns[0])).toBe("BRBRBRBR");
    expect(columns.map((c) => c.length)).toEqual([8, 4, 2, 1, 1]);
    expect(columns.at(-1)![0].id).toBe("F");
    const layout = chartLayout(columns, S);
    expectRule(columns, layout);
    for (let i = 0; i < 8; i += 2) {
      const [bye, real] = [columns[0][i], columns[0][i + 1]];
      expect(bye.into).toBe(real.into);
      expect(layout.boxes[real.id].y - (layout.boxes[bye.id].y + RH)).toBe(S.pairGap);
    }
    // Pairs are apart by the normal gap.
    expect(layout.boxes[columns[0][2].id].y - (layout.boxes[columns[0][1].id].y + 2 * RH)).toBe(S.gap);
    // Every round-2 box is fed by its bye box and its first match.
    for (const box of columns[1]) expect(box.feeders).toHaveLength(2);
    // The Final has one feeder here (the one-loss winner comes from the other side).
    expect(columns.at(-1)![0].feeders).toHaveLength(1);
    expect(layout.connectors.every((c) => !c.d.includes("NaN"))).toBe(true);
  });

  it("8 players: no bye boxes, first matches stacked by the normal gap", () => {
    const columns = noLossesColumns(viewOf(build(8)));
    expect(kinds(columns[0])).toBe("RRRR");
    expect(columns.map((c) => c.length)).toEqual([4, 2, 1, 1]);
    const layout = chartLayout(columns, S);
    expectRule(columns, layout);
    expect(layout.boxes[columns[0][1].id].y - (layout.boxes[columns[0][0].id].y + 2 * RH)).toBe(S.gap);
  });

  it("6 players: a bye box above each first match", () => {
    const columns = noLossesColumns(viewOf(build(6)));
    expect(kinds(columns[0])).toBe("BRBR");
    expectRule(columns, chartLayout(columns, S));
  });

  it("5 players: standard seed placement keeps the two bye boxes together", () => {
    const columns = noLossesColumns(viewOf(build(5)));
    expect(kinds(columns[0])).toBe("BRBB");
    const [, , b3, b4] = columns[0];
    expect(b3.into).toBe(b4.into);
    expectRule(columns, chartLayout(columns, S));
  });
});

describe("the one-loss side", () => {
  const byeFree = (view: TournamentDisplayView, columns: ChartBoxSpec[][]): void => {
    const byId = new Map(view.matches.map((m) => [m.id, m]));
    for (const box of columns.flat()) {
      if (box.hidden) continue;
      if (box.leafLabel) {
        expect(box.rows, box.id).toBe(1);
        continue;
      }
      const m = byId.get(box.id)!;
      expect(box.rows, box.id).toBe(2);
      expect(m.status, box.id).not.toBe("bye");
      expect(m.status, box.id).not.toBe("skipped");
      expect(m.players, box.id).not.toContain("bye");
    }
  };

  it("12 players: no bye anywhere, so it starts at its round-2 boxes", () => {
    const view = viewOf(build(12));
    const columns = oneLossColumns(view);
    byeFree(view, columns);
    const first = columns.flat().filter((b) => !b.hidden && !b.leafLabel).map((b) => view.matches.find((m) => m.id === b.id)!);
    expect(Math.min(...first.map((m) => m.round))).toBe(2);
    expect(columns.flat().filter((b) => !b.leafLabel).every((b) => b.feeders.length <= 2)).toBe(true);
    expectCentered(columns, chartLayout(columns, S));
  });

  it("8 players: losers round 1 is real matches, so it's drawn", () => {
    const view = viewOf(build(8));
    const columns = oneLossColumns(view);
    byeFree(view, columns);
    expect(columns.flat().filter((b) => !b.leafLabel).map((b) => view.matches.find((m) => m.id === b.id)!.round)).toContain(1);
    // Round 2 takes one winner from round 1 (the drop-in comes from the other side).
    expect(columns.flat().filter((b) => !b.leafLabel && view.matches.find((m) => m.id === b.id)?.round === 2).every((b) => b.feeders.length === 2)).toBe(true);
    expectCentered(columns, chartLayout(columns, S));
  });

  it("5 and 6 players: every standard one-loss box follows the feeder geometry", () => {
    for (const players of [5, 6]) {
      for (const state of [build(players), playOut(build(players), 4), playOut(build(players))]) {
        const view = viewOf(state);
        const columns = oneLossColumns(view);
        byeFree(view, columns);
        expect(columns.flat().filter((box) => !box.hidden && !box.leafLabel).map((box) => box.id).sort()).toEqual(oneLossMatches(view).map((match) => match.id).sort());
        expectCentered(columns, chartLayout(columns, S));
      }
    }
  });

  it.each([8, 13, 14, 16, 21])("fixed one-loss geometry preserves position order and unique connectors for %i players", (players) => {
    for (const state of [build(players), playOut(build(players), 5)]) {
    const view = viewOf(state);
    const labelToSource = new Map<string, string>();
    const numbers = chartMatchNumbers(view);
    expect([...numbers.values()].sort((a, b) => a - b)).toEqual(Array.from({ length: numbers.size }, (_, index) => index + 1));
    const drawnIds = [...noLossesColumns(view), ...oneLossColumns(view)].flat().filter((box) => !box.hidden && !box.leafLabel).map((box) => box.id);
    for (const id of drawnIds) if (view.matches.find((match) => match.id === id)?.status !== "bye") expect(numbers.has(id), `${players}: missing drawn box number for ${id}`).toBe(true);
    const noLossNumbers = view.matches.filter((match) => match.bracket === "winners").map((match) => numbers.get(match.id)).filter((number): number is number => number !== undefined);
    const ordinaryOneLossNumbers = oneLossColumns(view).flat().filter((box) => box.id !== view.stageFinals.bMatch).map((box) => numbers.get(box.id)).filter((number): number is number => number !== undefined);
    expect(noLossNumbers).toEqual([...noLossNumbers].sort((a, b) => a - b));
    expect(ordinaryOneLossNumbers).toEqual([...ordinaryOneLossNumbers].sort((a, b) => a - b));
    if (noLossNumbers.length && ordinaryOneLossNumbers.length) expect(Math.max(...noLossNumbers)).toBeLessThan(Math.min(...ordinaryOneLossNumbers));
    const bMatchNumber = view.stageFinals.bMatch ? numbers.get(view.stageFinals.bMatch) : undefined;
    const finalNumber = numbers.get("F");
    if (bMatchNumber !== undefined && finalNumber !== undefined) expect(bMatchNumber).toBeLessThan(finalNumber);
    const resetNumber = numbers.get("R");
    if (finalNumber !== undefined && resetNumber !== undefined) expect(finalNumber).toBeLessThan(resetNumber);
    for (const match of view.matches.filter((candidate) => numbers.has(candidate.id))) {
      expect(matchName(view, match)).not.toMatch(/\(| v |round/i);
    }
    for (const match of view.matches.filter((candidate) => numbers.has(candidate.id))) {
      for (const side of [0, 1] as const) {
        const wording = slotWording(view, match, side);
        let source = slotSources(view.matches).get(match.id)?.[side] ?? null;
        let sourceMatch = source && view.matches.find((candidate) => candidate.id === source!.matchId);
        for (let guard = 0; sourceMatch && isByeMatchHidden(sourceMatch) && source?.take === "winner" && guard <= view.matches.length; guard++) {
          const passSide = sourceMatch.players[0] === "bye" ? 1 : sourceMatch.players[1] === "bye" ? 0 : null;
          source = passSide === null ? null : slotSources(view.matches).get(sourceMatch.id)?.[passSide] ?? null;
          sourceMatch = source && view.matches.find((candidate) => candidate.id === source!.matchId);
        }
        if (wording.kind !== "pending" || !sourceMatch || !numbers.has(sourceMatch.id) || (sourceMatch.status === "bye" && source?.take === "loser")) continue;
        expect(wording.text, `${match.id}:${side}`).not.toMatch(/round|\(| v /i);
        const prior = labelToSource.get(wording.text);
        expect(prior === undefined || prior === sourceMatch.id, `label mapped to multiple matches: ${wording.text} (${prior}, ${sourceMatch.id}; ${[prior, sourceMatch.id].map((id) => `${id}=${numbers.get(id!) ?? "missing"}`).join(", ")})`).toBe(true);
        labelToSource.set(wording.text, sourceMatch.id);
      }
    }
    for (const match of view.matches) {
      for (const side of [0, 1] as const) {
        const wording = slotWording(view, match, side);
        if (wording.kind !== "pending") continue;
        const number = wording.text.match(/\bmatch (\d+)\b/);
        if (number) expect([...numbers.values()].filter((candidate) => candidate === Number(number[1]))).toHaveLength(1);
      }
    }
    const columns = oneLossColumns(view);
    const layout = chartLayout(columns, S);
    const byId = new Map(view.matches.map((match) => [match.id, match]));
    for (const column of columns) {
      const visible = column.filter((box) => !box.hidden && !box.leafLabel);
      const positions = visible.map((box) => byId.get(box.id)!.position);
      expect(positions).toEqual([...positions].sort((a, b) => a - b));
      const placed = column.filter((box) => !box.hidden).map((box) => layout.boxes[box.id]).sort((a, b) => a.y - b.y);
      for (let index = 1; index < placed.length; index++) {
        expect(placed[index].y, `${players}: ${JSON.stringify(column.map((box) => ({ id: box.id, y: layout.boxes[box.id].y, height: layout.boxes[box.id].height, leaf: box.leafLabel })))}`).toBeGreaterThanOrEqual(placed[index - 1].y + placed[index - 1].height);
      }
    }
    const specsById = new Map(columns.flat().map((box) => [box.id, box]));
    for (const leaf of columns.flat().filter((box) => box.leafLabel)) expect(leaf.leafLabel).not.toMatch(/round/i);
    const byMatchId = new Map(view.matches.map((match) => [match.id, match]));
    const sources = slotSources(view.matches);
    const hiddenIds = new Set(view.matches.filter((match) => match.bracket === "losers" && match.status !== "skipped" && match.status === "bye").map((match) => match.id));
    for (const match of oneLossMatches(view)) {
      const box = specsById.get(match.id)!;
      expect(box.feeders, `${match.id}: ${JSON.stringify(box.feeders)}`).toHaveLength(2);
      expect(box.feeders.every((feeder) => specsById.has(feeder.from)), match.id).toBe(true);
      for (const side of [0, 1] as const) {
        let source = sources.get(match.id)?.[side] ?? null;
        let sourceMatch = source && byMatchId.get(source.matchId);
        for (let guard = 0; sourceMatch && hiddenIds.has(sourceMatch.id) && source?.take === "winner" && guard <= view.matches.length; guard++) {
          const passSide = sourceMatch.players[0] === "bye" ? 1 : sourceMatch.players[1] === "bye" ? 0 : null;
          source = passSide === null ? null : sources.get(sourceMatch.id)?.[passSide] ?? null;
          sourceMatch = source && byMatchId.get(source.matchId);
        }
        if (sourceMatch?.bracket === "winners" && source?.take === "loser") {
          expect(box.feeders.some((feeder) => feeder.from === `__dropin__:${match.id}:${side}`), `${match.id}:${side} drop-in leaf`).toBe(true);
          const leaf = specsById.get(`__dropin__:${match.id}:${side}`);
          expect(leaf?.leafLabel, `${match.id}:${side} label`).toBeTruthy();
          expect(leaf?.rows, `${match.id}:${side} leaf height`).toBe(1);
        }
        const wording = slotWording(view, match, side);
        if (wording.kind === "pending") expect(wording.text, `${match.id}:${side} chart label`).not.toMatch(/round/i);
        if (wording.kind === "pending") {
          expect(wording.text).not.toMatch(/round/i);
          if (wording.text.startsWith("loser of ")) {
            expect(box.feeders.some((feeder) => feeder.from === `__dropin__:${match.id}:${side}`), `${match.id}:${side} visible loser row must have a leaf`).toBe(true);
          }
        }
      }
    }
    for (const box of columns.flat()) {
      if (box.leafLabel) expect(box.leafLabel, `${box.id} drop-in label`).not.toMatch(/round/i);
    }
    expectCentered(columns, layout);
    const visible = columns.flat().filter((box) => !box.hidden).map((box) => layout.boxes[box.id]);
    expect(Math.min(...visible.map((box) => box.y))).toBe(CHART_PADDING.top);
    expect(Math.max(...visible.map((box) => box.y + box.height)) + CHART_PADDING.bottom).toBe(layout.height);
    expect(layout.height, `${players} players should not accumulate blank vertical bands`).toBeLessThanOrEqual(players * 36);
    const grouped = new Map<string, Map<string, string[]>>();
    for (const connector of layout.connectors) {
      const source = layout.boxes[connector.fromId];
      const target = layout.boxes[connector.toId];
      const key = `${source.column}:${target.column}`;
      const x = connector.d.match(/H([\d.]+)V/)?.[1];
      expect(x).toBeDefined();
      const targets = grouped.get(key) ?? new Map<string, string[]>();
      targets.set(connector.toId, [...(targets.get(connector.toId) ?? []), x!]);
      grouped.set(key, targets);
    }
    for (const targets of grouped.values()) {
      for (const tracks of targets.values()) expect(new Set(tracks).size).toBe(1);
    }
    }
  });

});
