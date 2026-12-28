// The plain display shapes the read-only panels render (the bracket, the
// running order, the champion and standings, the chart). Pure types, no DB:
// On Roll's TournamentView (lib/tournament/view.ts) adds its stored-row fields
// on top of TournamentDisplayView.

import type { DoubleEliminationMatch, DoubleEliminationSide, DoubleEliminationState, MatchAction } from "./doubleElimination.engine";
import type { Seeding } from "./limits";

export type TournamentStatus = "setup" | "running" | "finished";

/** A player as the displays list them. */
export interface DisplayPlayer {
  /** The engine's player index (entry order). */
  index: number;
  name: string;
  seed: number;
}

export type PlayerRef = { index: number; name: string };
/** A resolved match slot: the player, `"bye"`, or null while not known yet. */
export type SlotView = PlayerRef | "bye" | null;

export interface MatchView extends Omit<DoubleEliminationMatch, "slots" | "status" | "winnerSide"> {
  slots: DoubleEliminationMatch["slots"];
  status: "waiting" | "ready" | "done" | "bye" | "skipped";
  players: [SlotView, SlotView];
  winner: DoubleEliminationSide | null;
  draw: boolean;
  scores: [number, number] | null;
  /** A walkover (rules § 9): `winner` went through without a game. No score; not a win in standings or reports. */
  walkover?: boolean;
  seq: number | null;
  length?: number | null;
  enteredBy?: string | null;
  changedBy?: string | null;
  enteredAt?: string | null;
  changedAt?: string | null;
}

/** The tournament's settings as the displays show them. */
export interface TournamentDisplayInfo {
  name: string;
  /** YYYY-MM-DD. */
  playedOn: string;
  format: "double_elimination";
  status: TournamentStatus;
  seeding: Seeding;
  byePlacement: "standard";
  grandFinalReset: boolean;
  /** The first two players out play one extra match ("LL") for a side prize. */
  luckyLoser: boolean;
  scoresRequired: boolean | null;
  matchLength: number | null;
  losersMatchLength: number | null;
  luckyLoserMatchLength: number | null;
}

/**
 * What the read-only displays use (display.ts, the bracket, the running
 * order, the champion and standings), and all a public page sends to the
 * browser.
 */
export interface TournamentDisplayView {
  tournament: TournamentDisplayInfo;
  /** By entry order (player index). */
  players: DisplayPlayer[];
  matches: MatchView[];
  /** Ids of the matches ready to play. */
  readyMatches: string[];
  champion: PlayerRef | null;
  stageFinals: { winners: string | null; losers: string | null; bMatch: string | null; luckyLoser: string | null };
  /** wins and matchesPlayed leave out walkovers (rules § 9). */
  standings: { place: number; player: number; wins: number; matchesPlayed: number }[];
  /** The lucky-loser match's winner, once played. */
  luckyLoserWinner: PlayerRef | null;
  /** Engine state for the shared chart (result audit details stay in the page view). */
  vanillaChartState?: DoubleEliminationState;
  /** What each match allows (§ 8, #430: open / undo / locked), by match id, from the engine's doubleEliminationMatchActions. The sheet, notice and Lab only read it. */
  matchActions: Record<string, MatchAction>;
}
