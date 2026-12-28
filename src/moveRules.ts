import { isDoubleEliminationNewcomerSpot, doubleEliminationMoveAllowed, doubleEliminationVisibleSeat, type DoubleEliminationMatch, type DoubleEliminationSide, type DoubleEliminationState } from "./doubleElimination.engine";

/**
 * The one place a NEW move's rules live (#424, #427). Every offer or save of a
 * move (the chart's Edit draw, losers Edit and Move player targets, planMove,
 * and the server's movePlayers / movePlayersBatch) asks these. Saved moves
 * replay through the engine's own check (doubleEliminationMoveAllowed), which skips the
 * holding-a-player check.
 *
 * A newcomer spot is a seat with an entry arrow (the engine's doubleEliminationEntryArrow): a
 * winners seat fed by the draw (round one, or round two through a bye), or a
 * losers seat fed by a drop-down arrow (directly or through a bye). A seat fed
 * by a real match's winner in the same bracket is never one. Bye boxes are
 * hidden, so only visible seats (a box with no bye) count. A seat in a hidden
 * bye box (the Edit draw names a bye advancer by their round-one bye seat)
 * stands for the visible seat it feeds (the engine's doubleEliminationVisibleSeat).
 *
 * movable: a visible newcomer spot that holds a player, in a box with no
 * result. No column limit.
 *
 * targets: visible newcomer spots in the same bracket, in a box with no
 * result, not a bye seat and not in the picked seat's own box (a swap inside
 * one box only flips its sides; the engine refuses it too). No column limit in
 * either bracket (the losers two-column window went in 0.2.0: one slow match
 * blocked moves further on). Taken spots are swaps; an empty
 * losers spot (its drop-down unplayed) swaps the two drop-down arrows. In
 * winners an empty newcomer spot can't exist, so winners targets are swaps.
 *
 * canMakeDoubleEliminationMove also asks the engine (doubleEliminationMoveAllowed) as a guard; the two agree.
 */
export interface MoveSlot { matchId: string; side: DoubleEliminationSide }

const OPEN: DoubleEliminationMatch["status"][] = ["ready", "waiting"];
const SIDES = [0, 1] as const;

const hasResult = (state: DoubleEliminationState, matchId: string): boolean => state.results.some((result) => result.matchId === matchId);
const sameSlot = (a: MoveSlot, b: MoveSlot): boolean => a.matchId === b.matchId && a.side === b.side;

/**
 * The first two drawn losers columns that still have an unplayed match.
 * @deprecated No longer used by the move rule (0.2.0: losers targets have no
 * column limit). Kept so callers don't break; it will be removed later.
 */
export function losersWindow(state: DoubleEliminationState): number[] {
  const drawn = state.matches.filter((match) => match.bracket === "losers" && !match.slots.includes("bye"));
  const rounds = [...new Set(drawn.map((match) => match.round))].sort((a, b) => a - b);
  return rounds.filter((round) => drawn.some((match) => match.round === round && OPEN.includes(match.status))).slice(0, 2);
}

/** A visible winners or losers box that is still open and has no result. */
function openVisibleBox(state: DoubleEliminationState, match: DoubleEliminationMatch): boolean {
  return (match.bracket === "winners" || match.bracket === "losers") && OPEN.includes(match.status) && !match.slots.includes("bye") && !hasResult(state, match.id);
}

/** The visible newcomer spots that hold a player, in a box with no result. */
export function doubleEliminationMovableSpots(state: DoubleEliminationState): MoveSlot[] {
  return state.matches.filter((match) => openVisibleBox(state, match)).flatMap((match) =>
    SIDES.filter((side) => typeof match.slots[side] === "number" && isDoubleEliminationNewcomerSpot(state, match.id, side)).map((side) => ({ matchId: match.id, side })));
}

/** The visible seat a place stands for (a hidden bye seat maps forward), or null. */
function visible(state: DoubleEliminationState, place: MoveSlot): MoveSlot | null {
  return doubleEliminationVisibleSeat(state.matches, state.sources ?? [], place.matchId, place.side);
}

/** Where the player at `from` may go: see the rule above. Empty when `from` can't be picked. */
export function doubleEliminationMoveTargets(state: DoubleEliminationState, from: MoveSlot): MoveSlot[] {
  const seat = visible(state, from);
  const source = seat && state.matches.find((match) => match.id === seat.matchId);
  if (!seat || !source || !doubleEliminationMovableSpots(state).some((spot) => sameSlot(spot, seat))) return [];
  return state.matches.filter((match) => match.bracket === source.bracket && match.id !== seat.matchId && openVisibleBox(state, match)).flatMap((match) =>
    SIDES.filter((side) => match.slots[side] !== "bye" && isDoubleEliminationNewcomerSpot(state, match.id, side)).map((side) => ({ matchId: match.id, side })));
}

/** Whether the player in this place can be picked for a new move. */
export function canPickForDoubleEliminationMove(state: DoubleEliminationState, matchId: string, side: DoubleEliminationSide): boolean {
  const seat = visible(state, { matchId, side });
  return seat !== null && doubleEliminationMovableSpots(state).some((spot) => sameSlot(spot, seat));
}

/** A new move is offered and saved only when `to` is one of `from`'s targets and the engine accepts it (implied; kept as a guard). */
export function canMakeDoubleEliminationMove(state: DoubleEliminationState, from: MoveSlot, to: MoveSlot): boolean {
  const seat = visible(state, to);
  return seat !== null && doubleEliminationMoveTargets(state, from).some((spot) => sameSlot(spot, seat)) && doubleEliminationMoveAllowed(state, from.matchId, from.side, to.matchId, to.side);
}
