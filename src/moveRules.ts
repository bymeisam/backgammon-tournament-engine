import { isNewcomerSpot, vanillaMoveAllowed, visibleSeat, type VanillaMatch, type VanillaSide, type VanillaState } from "./doubleElimination.engine";

/**
 * The one place a NEW move's rules live (#424, #427). Every offer or save of a
 * move (the chart's Edit draw, losers Edit and Move player targets, planMove,
 * and the server's movePlayers / movePlayersBatch) asks these. Saved moves
 * replay through the engine's own check (vanillaMoveAllowed), which skips the
 * holding-a-player check.
 *
 * A newcomer spot is a seat with an entry arrow (the engine's entryArrow): a
 * winners seat fed by the draw (round one, or round two through a bye), or a
 * losers seat fed by a drop-down arrow (directly or through a bye). A seat fed
 * by a real match's winner in the same bracket is never one. Bye boxes are
 * hidden, so only visible seats (a box with no bye) count. A seat in a hidden
 * bye box (the Edit draw names a bye advancer by their round-one bye seat)
 * stands for the visible seat it feeds (the engine's visibleSeat).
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
 * canMoveTo also asks the engine (vanillaMoveAllowed) as a guard; the two agree.
 */
export interface MoveSlot { matchId: string; side: VanillaSide }

const OPEN: VanillaMatch["status"][] = ["ready", "waiting"];
const SIDES = [0, 1] as const;

const hasResult = (state: VanillaState, matchId: string): boolean => state.results.some((result) => result.matchId === matchId);
const sameSlot = (a: MoveSlot, b: MoveSlot): boolean => a.matchId === b.matchId && a.side === b.side;

/**
 * The first two drawn losers columns that still have an unplayed match.
 * @deprecated No longer used by the move rule (0.2.0: losers targets have no
 * column limit). Kept so callers don't break; it will be removed later.
 */
export function losersWindow(state: VanillaState): number[] {
  const drawn = state.matches.filter((match) => match.bracket === "losers" && !match.slots.includes("bye"));
  const rounds = [...new Set(drawn.map((match) => match.round))].sort((a, b) => a - b);
  return rounds.filter((round) => drawn.some((match) => match.round === round && OPEN.includes(match.status))).slice(0, 2);
}

/** A visible winners or losers box that is still open and has no result. */
function openVisibleBox(state: VanillaState, match: VanillaMatch): boolean {
  return (match.bracket === "winners" || match.bracket === "losers") && OPEN.includes(match.status) && !match.slots.includes("bye") && !hasResult(state, match.id);
}

/** The visible newcomer spots that hold a player, in a box with no result. */
export function movableSpots(state: VanillaState): MoveSlot[] {
  return state.matches.filter((match) => openVisibleBox(state, match)).flatMap((match) =>
    SIDES.filter((side) => typeof match.slots[side] === "number" && isNewcomerSpot(state, match.id, side)).map((side) => ({ matchId: match.id, side })));
}

/** The visible seat a place stands for (a hidden bye seat maps forward), or null. */
function visible(state: VanillaState, place: MoveSlot): MoveSlot | null {
  return visibleSeat(state.matches, state.sources ?? [], place.matchId, place.side);
}

/** Where the player at `from` may go: see the rule above. Empty when `from` can't be picked. */
export function targetsFor(state: VanillaState, from: MoveSlot): MoveSlot[] {
  const seat = visible(state, from);
  const source = seat && state.matches.find((match) => match.id === seat.matchId);
  if (!seat || !source || !movableSpots(state).some((spot) => sameSlot(spot, seat))) return [];
  return state.matches.filter((match) => match.bracket === source.bracket && match.id !== seat.matchId && openVisibleBox(state, match)).flatMap((match) =>
    SIDES.filter((side) => match.slots[side] !== "bye" && isNewcomerSpot(state, match.id, side)).map((side) => ({ matchId: match.id, side })));
}

/** Whether the player in this place can be picked for a new move. */
export function canPickForMove(state: VanillaState, matchId: string, side: VanillaSide): boolean {
  const seat = visible(state, { matchId, side });
  return seat !== null && movableSpots(state).some((spot) => sameSlot(spot, seat));
}

/** A new move is offered and saved only when `to` is one of `from`'s targets and the engine accepts it (implied; kept as a guard). */
export function canMoveTo(state: VanillaState, from: MoveSlot, to: MoveSlot): boolean {
  const seat = visible(state, to);
  return seat !== null && targetsFor(state, from).some((spot) => sameSlot(spot, seat)) && vanillaMoveAllowed(state, from.matchId, from.side, to.matchId, to.side);
}
