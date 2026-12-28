// Test fixture for the view helpers' tests (not exported from either entry
// point): the display view a stored "Monday club" tournament gets, built with
// the adapter alone. lib/tournament/view.test.ts checks it equals On Roll's
// toDisplayView(buildTournamentView(...)) for the same state, so the helpers'
// tests keep testing the view the app really renders.

import type { DoubleEliminationState } from "./doubleElimination.engine";
import { doubleEliminationDisplayView } from "./stateView";
import type { TournamentDisplayView } from "./types";

/** Settings of the stored tournament row the tests stand for. */
export const TEST_TOURNAMENT = { name: "Monday club", playedOn: "2026-10-19", matchLength: 7, losersMatchLength: null } as const;

/** `names` by player index; a missing name becomes `fallback(index)`. */
export function testDisplayView(state: DoubleEliminationState, names: string[], fallback: (index: number) => string = (i) => `Player ${i + 1}`): TournamentDisplayView {
  const allNames = Array.from({ length: state.playerCount }, (_, i) => names[i] ?? fallback(i));
  const view = doubleEliminationDisplayView(state, allNames, TEST_TOURNAMENT);
  return {
    ...view,
    tournament: { ...view.tournament, status: "running", luckyLoserMatchLength: null },
    players: [...view.players].sort((a, b) => a.index - b.index),
    matches: view.matches.map((match) => {
      const result = state.results.find((item) => item.matchId === match.id);
      const configured = match.id === "LL" ? null : match.bracket === "losers" ? TEST_TOURNAMENT.losersMatchLength : TEST_TOURNAMENT.matchLength;
      return { ...match, length: result?.matchLength ?? configured, enteredBy: null, changedBy: null, enteredAt: null, changedAt: null };
    }),
  };
}
