// Where each box sits in the tournament chart (app/tournaments/[id]/
// TournamentChart.tsx), and the elbow connectors between them. Pure.
//
// One routine lays out every side (reports/2026-10-22-tournament-flow-redesign.md
// § 15.3, § 16.5, § 17, § 18.1; mockup design/mockups/tournament-flow-e12.html,
// layout()). A match box is two rows high, a bye box one. Column by column:
//   - no feeder on this side: stacked at the next free place (a bye box sits
//     close above the box it pairs with, the small pair gap; otherwise the
//     normal gap);
//   - one feeder: the row it feeds lines up with the middle of the feeder;
//   - two feeders: centred between them.
// Connectors leave from the middle of the source box, whatever its height, and
// enter the middle of the row they feed.

import { fixedBracketMatches, isByeMatchHidden, slotSources } from "./display";
import { slotWording } from "./flowText";
import type { MatchView, TournamentDisplayView } from "./types";

export interface ChartSizes {
  boxWidth: number;
  /** One name row; a match box is two rows, a bye box one. */
  rowHeight: number;
  columnGap: number;
  /** Between stacked boxes. */
  gap: number;
  /** Between a bye box and the box it pairs with (both feed the same match). */
  pairGap: number;
}

/** Phone and md+ sizes, as in the mockup. */
export const CHART_SIZES = {
  phone: { boxWidth: 148, rowHeight: 44, columnGap: 28, gap: 14, pairGap: 6 },
  wide: { boxWidth: 190, rowHeight: 44, columnGap: 44, gap: 18, pairGap: 8 },
} as const satisfies Record<string, ChartSizes>;

/** Padding inside the canvas: above the first box, below the last, after the last column. */
export const CHART_PADDING = { top: 6, bottom: 8, right: 4 } as const;

export interface ChartFeeder {
  /** The box whose winner goes on. */
  from: string;
  /** The row of this box it feeds. */
  slot: 0 | 1;
}

export interface ChartBoxSpec {
  id: string;
  rows: 1 | 2;
  /** Text for a one-row leaf that represents a drop from the other bracket. */
  leafLabel?: string;
  /** A positioning-only slot (hidden loser bye); it still reserves a leaf position and feeds later matches. */
  hidden?: boolean;
  /** Boxes in this chart that feed this one. */
  feeders: ChartFeeder[];
  /** The box this one's winner goes to, if any (decides the small pair gap). */
  into: string | null;
}

export interface ChartBoxPlace {
  x: number;
  y: number;
  height: number;
  column: number;
}

export interface ChartConnector {
  fromId: string;
  toId: string;
  slot: 0 | 1;
  d: string;
}

export interface ChartLayout {
  width: number;
  height: number;
  boxes: Record<string, ChartBoxPlace>;
  connectors: ChartConnector[];
}

const columnX = (column: number, sizes: ChartSizes): number => column * (sizes.boxWidth + sizes.columnGap);

function canvasWidth(columns: number, sizes: ChartSizes): number {
  return columns === 0 ? 0 : columnX(columns - 1, sizes) + sizes.boxWidth + CHART_PADDING.right;
}

/**
 * Keeps only the feeders that sit in an earlier column. A one-loss move can
 * carry a feeder link along with the moved player, so a box may be "fed" by a
 * box in its own column (#423); lining it up with that box drew them on top of
 * each other. Without moves every feeder is already in an earlier column, so
 * this changes nothing there.
 */
function earlierColumnFeeders(columns: ChartBoxSpec[][]): ChartBoxSpec[][] {
  const columnIndex = new Map<string, number>();
  columns.forEach((column, c) => column.forEach((box) => columnIndex.set(box.id, c)));
  return columns.map((column, c) => column.map((box) => {
    const feeders = box.feeders.filter((f) => (columnIndex.get(f.from) ?? Infinity) < c);
    return feeders.length === box.feeders.length ? box : { ...box, feeders };
  }));
}

/** Lays out columns of boxes (left to right); a feeder counts only from an earlier column. */
export function chartLayout(inputColumns: ChartBoxSpec[][], sizes: ChartSizes): ChartLayout {
  const columns = earlierColumnFeeders(inputColumns);
  const RH = sizes.rowHeight;
  const top = new Map<string, number>();
  const heightOf = new Map<string, number>();
  const columnOf = new Map<string, number>();
  const mid = (id: string): number => top.get(id)! + heightOf.get(id)! / 2;
  let leaf = 0;
  let previous: { box: ChartBoxSpec; column: number } | null = null;
  const balancedCenters = columns.flat().some((box) => box.leafLabel)
    ? balancedTreeCenters(columns, sizes)
    : null;

  let displayColumns = 0;
  columns.forEach((column, c) => {
    const displayColumn = displayColumns;
    for (const box of column) {
      const height = box.rows * RH;
      const feeders = box.feeders.filter((f) => top.has(f.from)).sort((a, b) => a.slot - b.slot);
      let t: number;
      if (balancedCenters?.has(box.id)) {
        t = balancedCenters.get(box.id)! - height / 2;
      } else if (feeders.length === 0) {
        if (previous) {
          const pairs =
            previous.column === c &&
            (previous.box.rows === 1 || box.rows === 1) &&
            previous.box.into !== null &&
            previous.box.into === box.into;
          leaf += pairs ? sizes.pairGap : sizes.gap;
        }
        t = leaf;
        leaf += height;
        previous = { box, column: c };
      } else {
        const lined = feeders.map((f) => mid(f.from) - RH * (f.slot + 0.5));
        t = lined.reduce((sum, v) => sum + v, 0) / lined.length;
      }
      top.set(box.id, t);
      heightOf.set(box.id, height);
      columnOf.set(box.id, displayColumn);
      }
    // Guard against overlap inside this column (#423). After a one-loss move a
    // box with no drawn feeder is stacked at the leaf cursor, which doesn't
    // know about boxes lined up with their feeders, so the two could collide.
    // Only a real overlap moves a box (never "closer than the gap"), so charts
    // without moves, including the small bye-pair gap, are unchanged.
    const visible = column
      .map((box, index) => ({ box, index }))
      .filter(({ box }) => !box.hidden)
      .sort((a, b) => top.get(a.box.id)! - top.get(b.box.id)! || a.index - b.index);
    let previousBottom = -Infinity;
    for (const { box } of visible) {
      let t = top.get(box.id)!;
      if (t < previousBottom - 0.001) {
        t = previousBottom + sizes.gap;
        top.set(box.id, t);
        leaf = Math.max(leaf, t + heightOf.get(box.id)!);
      }
      previousBottom = Math.max(previousBottom, t + heightOf.get(box.id)!);
    }
    if (column.some((box) => !box.hidden)) displayColumns++;
  });

  const specById = new Map(columns.flat().map((box) => [box.id, box]));
  const visibleTops = [...top].filter(([id]) => !specById.get(id)?.hidden).map(([, y]) => y);
  const min = visibleTops.length ? Math.min(...visibleTops) : Math.min(0, ...top.values());
  const boxes: ChartLayout["boxes"] = {};
  let bottom = 0;
  for (const [id, t] of top) {
    const y = t - min + CHART_PADDING.top;
    boxes[id] = { x: columnX(columnOf.get(id)!, sizes), y, height: heightOf.get(id)!, column: columnOf.get(id)! };
    bottom = Math.max(bottom, y + heightOf.get(id)!);
  }

  const connectors: ChartConnector[] = [];
  const pendingConnectors: { fromId: string; toId: string; slot: 0 | 1; x1: number; y1: number; x2: number; y2: number; fromColumn: number; toColumn: number }[] = [];
  for (const column of columns) {
    for (const box of column) {
      for (const f of box.feeders) {
        if (box.hidden || specById.get(f.from)?.hidden) continue;
        const from = boxes[f.from];
        if (!from) continue;
        const to = boxes[box.id];
        // Never a connector within one column (feeders are already limited
        // to earlier columns above; this also covers a collapsed hidden column).
        if (from.column >= to.column) continue;
        const x1 = from.x + sizes.boxWidth;
        const y1 = from.y + from.height / 2;
        const x2 = to.x;
        const y2 = to.y + RH * (f.slot + 0.5);
        if (x2 <= x1) continue;
        pendingConnectors.push({ fromId: f.from, toId: box.id, slot: f.slot, x1, y1, x2, y2, fromColumn: from.column, toColumn: to.column });
      }
    }
  }

  const groups = new Map<string, typeof pendingConnectors>();
  for (const connector of pendingConnectors) {
    groups.set(connector.toId, [...(groups.get(connector.toId) ?? []), connector]);
  }
  for (const group of groups.values()) {
    group.forEach((connector) => {
      // The two inputs of a match use one shared fork spine, like the
      // winners-side tree. Keeping one elbow per path made a fork look split.
      const xm = connector.x1 + (connector.x2 - connector.x1) / 2;
      connectors.push({
        fromId: connector.fromId,
        toId: connector.toId,
        slot: connector.slot,
        d: `M${connector.x1} ${connector.y1}H${xm}V${connector.y2}H${connector.x2}`,
      });
    });
  }

  return {
    width: canvasWidth(displayColumns, sizes),
    height: top.size === 0 ? 0 : bottom + CHART_PADDING.bottom,
    boxes,
    connectors,
  };
}

/**
 * A tidy, bottom-up placement for the fixed one-loss tree. Each match is
 * centred between its feeders; the two feeder subtrees are separated enough
 * that boxes never overlap in any column. The ordinary column layout above
 * remains unchanged for the winners bracket and queue charts.
 */
function balancedTreeCenters(columns: ChartBoxSpec[][], sizes: ChartSizes): Map<string, number> {
  type Extent = { top: number; bottom: number };
  type Measure = { top: number; bottom: number; childOffsets: { id: string; y: number }[]; byColumn: Map<number, Extent> };
  const specs = columns.flat();
  const byId = new Map(specs.map((box) => [box.id, box]));
  const columnById = new Map<string, number>();
  let displayColumn = 0;
  for (const column of columns) {
    for (const box of column) columnById.set(box.id, displayColumn);
    if (column.some((box) => !box.hidden)) displayColumn++;
  }
  const memo = new Map<string, Measure>();
  const active = new Set<string>();
  const measure = (id: string): Measure => {
    const found = memo.get(id);
    if (found) return found;
    const box = byId.get(id)!;
    const height = box.rows * sizes.rowHeight;
    const children = box.feeders.filter((feeder) => byId.has(feeder.from)).sort((a, b) => a.slot - b.slot);
    if (active.has(id)) return { top: -height / 2, bottom: height / 2, childOffsets: [], byColumn: new Map([[columnById.get(id)!, { top: -height / 2, bottom: height / 2 }]]) };
    active.add(id);
    const childMeasures = children.map((child) => ({ id: child.from, measure: measure(child.from) }));
    active.delete(id);
    let childOffsets: Measure["childOffsets"] = [];
    if (childMeasures.length === 1) {
      childOffsets = [{ id: childMeasures[0].id, y: 0 }];
    } else if (childMeasures.length >= 2) {
      const first = childMeasures[0].measure;
      const second = childMeasures[1].measure;
      // Keep sibling subtrees apart only where their boxes share a column.
      // Comparing their full vertical extents made unrelated boxes in later
      // rounds force large empty bands between phone-visible match blocks.
      let separation = sizes.rowHeight;
      for (const [column, firstExtent] of first.byColumn) {
        const secondExtent = second.byColumn.get(column);
        if (secondExtent) separation = Math.max(separation, firstExtent.bottom - secondExtent.top + sizes.gap);
      }
      const distance = separation;
      childOffsets = [{ id: childMeasures[0].id, y: -distance / 2 }, { id: childMeasures[1].id, y: distance / 2 }];
    }
    const byColumn = new Map<number, Extent>([[columnById.get(id)!, { top: -height / 2, bottom: height / 2 }]]);
    childOffsets.forEach((child, index) => {
      for (const [column, extent] of childMeasures[index].measure.byColumn) {
        const shifted = { top: extent.top + child.y, bottom: extent.bottom + child.y };
        const previous = byColumn.get(column);
        byColumn.set(column, previous
          ? { top: Math.min(previous.top, shifted.top), bottom: Math.max(previous.bottom, shifted.bottom) }
          : shifted);
      }
    });
    const top = Math.min(...[...byColumn.values()].map((extent) => extent.top));
    const bottom = Math.max(...[...byColumn.values()].map((extent) => extent.bottom));
    const result = { top, bottom, childOffsets, byColumn };
    memo.set(id, result);
    return result;
  };

  const hasParent = new Set(specs.flatMap((box) => box.feeders.map((feeder) => feeder.from)));
  const roots = specs.filter((box) => !hasParent.has(box.id)).sort((a, b) => a.id.localeCompare(b.id));
  const centers = new Map<string, number>();
  let cursor = 0;
  const place = (id: string, center: number, seen = new Set<string>()): void => {
    if (seen.has(id) || centers.has(id)) return;
    seen.add(id);
    centers.set(id, center);
    for (const child of measure(id).childOffsets) place(child.id, center + child.y, seen);
    seen.delete(id);
  };
  for (const root of roots) {
    const rootMeasure = measure(root.id);
    const center = cursor - rootMeasure.top;
    place(root.id, center);
    cursor = center + rootMeasure.bottom + sizes.gap;
  }
  // In a malformed or partly skipped tree, preserve a deterministic fallback
  // for nodes not reachable from a terminal match.
  for (const box of specs) {
    if (centers.has(box.id)) continue;
    const m = measure(box.id);
    const center = cursor - m.top;
    place(box.id, center);
    cursor = center + m.bottom + sizes.gap;
  }
  return centers;
}

/** The strip under the trees: two-row boxes side by side, no connectors. */
export function stripLayout(ids: string[], sizes: ChartSizes): ChartLayout {
  const boxes: ChartLayout["boxes"] = {};
  ids.forEach((id, i) => {
    boxes[id] = { x: columnX(i, sizes), y: CHART_PADDING.top, height: 2 * sizes.rowHeight, column: i };
  });
  return {
    width: canvasWidth(ids.length, sizes),
    height: ids.length === 0 ? 0 : CHART_PADDING.top + 2 * sizes.rowHeight + CHART_PADDING.bottom,
    boxes,
    connectors: [],
  };
}

// ---------------------------------------------------------------------------
// The columns of each side, from the view

const byPosition = (a: MatchView, b: MatchView): number => a.position - b.position;

function byRound(matches: MatchView[]): MatchView[][] {
  const rounds = [...new Set(matches.map((m) => m.round))].sort((a, b) => a - b);
  return rounds.map((round) => matches.filter((m) => m.round === round).sort(byPosition));
}

function specs(columns: MatchView[][], target: (m: MatchView) => { matchId: string; side: 0 | 1 } | null): ChartBoxSpec[][] {
  const drawn = new Set(columns.flat().map((m) => m.id));
  const feeders = new Map<string, ChartFeeder[]>();
  for (const m of columns.flat()) {
    const to = target(m);
    if (!to || !drawn.has(to.matchId)) continue;
    feeders.set(to.matchId, [...(feeders.get(to.matchId) ?? []), { from: m.id, slot: to.side }]);
  }
  return columns.map((column) =>
    column.map((m) => ({
      id: m.id,
      rows: m.status === "bye" ? 1 : 2,
      feeders: feeders.get(m.id) ?? [],
      into: target(m)?.matchId ?? null,
    })),
  );
}

/**
 * The no-losses side, "No losses yet, then the final": column 1 is every name
 * in draw order (each first match, and a one-row bye box for each round-1
 * bye), then the later no-losses rounds, then the Final.
 */
export function noLossesColumns(view: TournamentDisplayView): ChartBoxSpec[][] {
  const round1 = view.matches
    .filter((m) => m.bracket === "winners" && m.round === 1)
    .filter((m) => m.status !== "bye" || m.players.some((p) => p !== null && p !== "bye"))
    .sort(byPosition);
  const later = fixedBracketMatches(view, "winners").filter((m) => m.round > 1 && m.status !== "skipped");
  const final = view.matches.filter((m) => m.bracket === "final" && m.status !== "skipped");
  const columns = [round1, ...byRound(later), final].filter((column) => column.length > 0);
  return specs(columns, (m) => m.winnerTo);
}

/** The one-loss matches the fixed chart draws: never a bye, never a skipped match. */
export function oneLossMatches(view: TournamentDisplayView): MatchView[] {
  return fixedBracketMatches(view, "losers").filter((m) => !isByeMatchHidden(m) && m.status !== "skipped");
}

/**
 * The one-loss side (fixed pairing): no bye anywhere. A hidden bye match
 * passes its one player on, so a drawn match whose winner goes through one
 * still feeds the box that player lands in.
 */
export function oneLossColumns(view: TournamentDisplayView): ChartBoxSpec[][] {
  const drawn = oneLossMatches(view);
  const hidden = view.matches.filter((m) =>
    m.bracket === "losers" && m.status !== "skipped" && isByeMatchHidden(m));
  const all = [...drawn, ...hidden].sort((a, b) => a.round - b.round || byPosition(a, b));
  const drawnIds = new Set(drawn.map((m) => m.id));
  const hiddenIds = new Set(hidden.map((m) => m.id));
  const chartId = (matchId: string) => hiddenIds.has(matchId) ? `__reserved__:${matchId}` : matchId;
  const byId = new Map(view.matches.map((m) => [m.id, m]));
  const feeders = new Map<string, ChartFeeder[]>();
  const into = new Map<string, string | null>();
  const sources = slotSources(view.matches);
  const leavesByRound = new Map<number, ChartBoxSpec[]>();
  const noLossDropInSource = (matchId: string, take: "winner" | "loser"): boolean => {
    let sourceMatch = byId.get(matchId);
    let sourceTake = take;
    for (let guard = 0; sourceMatch && guard <= view.matches.length; guard++) {
      if (sourceMatch.bracket === "winners" && sourceTake === "loser") return sourceMatch.status !== "bye";
      if (sourceMatch.bracket !== "losers" || sourceTake !== "winner" || !hiddenIds.has(sourceMatch.id)) return false;
      const passingSide = sourceMatch.players[0] === "bye" ? 1 : sourceMatch.players[1] === "bye" ? 0 : null;
      if (passingSide === null) return false;
      const previous = sources.get(sourceMatch.id)?.[passingSide];
      if (!previous) return false;
      sourceTake = previous.take;
      sourceMatch = byId.get(previous.matchId);
    }
    return false;
  };
  for (const match of all) {
    for (const side of [0, 1] as const) {
      const source = sources.get(match.id)?.[side];
      const sourceMatch = source && byId.get(source.matchId);
      if (!source || !sourceMatch) continue;
      const destinationId = chartId(match.id);
      const sourceId = chartId(source.matchId);
      into.set(sourceId, destinationId);
      if (noLossDropInSource(source.matchId, source.take) && drawnIds.has(match.id)) {
        const leafId = `__dropin__:${match.id}:${side}`;
        const slot = slotWording(view, match, side);
        const label = slot.kind === "player" ? slot.player.name : slot.kind === "pending" ? slot.text : "Loser";
        const leaves = leavesByRound.get(match.round) ?? [];
        leaves.push({ id: leafId, rows: 1, leafLabel: label, feeders: [], into: match.id });
        leavesByRound.set(match.round, leaves);
        const targetFeeders = feeders.get(match.id) ?? [];
        targetFeeders.push({ from: leafId, slot: side });
        feeders.set(match.id, targetFeeders);
      } else if (sourceMatch.bracket === "losers" && source.take === "winner" && (drawnIds.has(source.matchId) || hiddenIds.has(source.matchId))) {
        const targetFeeders = feeders.get(destinationId) ?? [];
        targetFeeders.push({ from: sourceId, slot: side });
        feeders.set(destinationId, targetFeeders);
      }
    }
  }
  const matchRounds = byRound(all);
  const result: ChartBoxSpec[][] = [];
  matchRounds.forEach((round, index) => {
    const leaves = leavesByRound.get(round[0]?.round ?? index + 1) ?? [];
    if (leaves.length) result.push(leaves);
    result.push(round.map((match) => {
      const isHidden = hiddenIds.has(match.id);
      return {
        id: chartId(match.id),
        rows: 2 as const,
        hidden: isHidden,
        feeders: feeders.get(chartId(match.id)) ?? [],
        into: into.get(chartId(match.id)) ?? null,
      };
    }));
  });
  return result;
}
