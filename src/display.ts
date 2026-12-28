// What the tournament pages (app/tournaments/) show for a TournamentView:
// round names, the rows of a match box or card, the result sheet's
// consequence line, the finishing places and the "6 of 14 played" count.
// Pure (no DB, no React), so client components import it and it's unit-tested.

import { doubleEliminationExplicitSkips } from "./doubleElimination.engine";
import type { MatchView, PlayerRef, TournamentDisplayView } from "./types";

/**
 * A skipped match skipped by its own action (a drawn semi, or End closing it),
 * which shows as a draw; one skipped only because another was shows as "Not
 * needed" (#431). The engine's doubleEliminationExplicitSkips decides; a view without engine
 * state counts every skip as its own.
 */
export function isOwnSkip(view: Pick<TournamentDisplayView, "vanillaChartState">, matchId: string): boolean {
  const state = view.vanillaChartState;
  return !state || doubleEliminationExplicitSkips(state).has(matchId);
}

/** Which part of the bracket a match is shown in, and its round group. */
export interface RoundGroup {
  /** "W2", "L3" (one-loss rounds), "F", "R", "LL" (lucky loser). */
  key: string;
  /** The short code shown before the name ("W2", "L", "F", "R", "LL"). */
  code: string;
  name: string;
  matches: MatchView[];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Mon 20 Oct 2026" from a YYYY-MM-DD date (a calendar day, so no time zone). */
export function formatPlayedOn(isoDay: string): string {
  const d = new Date(`${isoDay}T00:00:00.000Z`);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function maxRound(matches: MatchView[], bracket: MatchView["bracket"]): number {
  return matches.reduce((max, m) => (m.bracket === bracket && m.round > max ? m.round : max), 0);
}

export function groupKey(m: MatchView): string {
  if (m.bracket === "winners") return `W${m.round}`;
  if (m.bracket === "losers") return `L${m.round}`;
  if (m.bracket === "luckyLoser") return "LL";
  return m.bracket === "final" ? "F" : "R";
}

export const LUCKY_LOSER_NAME = "Lucky loser";

/** Empty bye matches are engine bookkeeping; the advancing player appears in the following round. */
export function isByeMatchHidden(m: Pick<MatchView, "bracket" | "round" | "status" | "players">): boolean {
  return (m.bracket === "winners" && m.status === "bye") ||
    (m.bracket === "losers" && (m.status === "bye" || m.players.includes("bye")));
}

interface MatchPossibility {
  /** Whether this match can be played with two real players. */
  playable: boolean;
  /** Whether its winner can be a real player (including a player advancing by bye). */
  winner: boolean;
  /** Whether it can produce a real loser. */
  loser: boolean;
}

/**
 * Work out which fixed-bracket matches can ever contain two real players.
 * This follows the winner/loser links, so empty bye rounds can be removed
 * before any results have been entered as well as after byes are resolved.
 */
function fixedMatchPossibilities(matches: MatchView[]): Map<string, MatchPossibility> {
  const sources = slotSources(matches);
  const possible = new Map(matches.map((m) => [m.id, { playable: false, winner: false, loser: false }]));
  for (let pass = 0; pass <= matches.length; pass++) {
    let changed = false;
    for (const m of matches) {
      const sideCanHavePlayer = ([0, 1] as const).map((side) => {
        const player = m.players[side];
        if (player === "bye") return false;
        if (player !== null) return true;
        const source = sources.get(m.id)?.[side];
        if (!source) return false;
        const upstream = possible.get(source.matchId);
        return source.take === "winner" ? upstream?.winner ?? false : upstream?.loser ?? false;
      });
      const next = {
        playable: sideCanHavePlayer[0] && sideCanHavePlayer[1],
        winner: sideCanHavePlayer[0] || sideCanHavePlayer[1],
        loser: sideCanHavePlayer[0] && sideCanHavePlayer[1],
      };
      const before = possible.get(m.id)!;
      if (before.playable !== next.playable || before.winner !== next.winner || before.loser !== next.loser) {
        possible.set(m.id, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return possible;
}

/** The drawable matches in a fixed winners or losers bracket. */
export function fixedBracketMatches(view: TournamentDisplayView, bracket: "winners" | "losers"): MatchView[] {
  const possible = fixedMatchPossibilities(view.matches);
  return view.matches.filter((m) => m.bracket === bracket && possible.get(m.id)?.playable);
}

/**
 * Lucky loser on: the "LL" match, or, until two players are out, a
 * placeholder for it (status "waiting", no players). Null when off.
 */
export function luckyLoserMatchView(view: TournamentDisplayView): MatchView | null {
  if (!view.tournament.luckyLoser) return null;
  const real = view.matches.find((m) => m.bracket === "luckyLoser");
  if (real) return real;
  return {
    id: "LL",
    bracket: "luckyLoser",
    round: 1,
    position: 1,
    slots: [null, null],
    players: [null, null],
    winner: null,
    draw: false,
    scores: null,
    status: "waiting",
    seq: null,
    winnerTo: null,
    loserTo: null,
  };
}

/** "Winners round 2", "Winners final", "Losers round 3", "Losers final", "Final", "Reset", "Lucky loser". */
export function roundName(m: MatchView, view: TournamentDisplayView): string {
  if (m.bracket === "winners") return m.round === maxRound(view.matches, "winners") ? "Winners final" : `Winners round ${m.round}`;
  if (m.bracket === "losers") {
    return m.round === maxRound(view.matches, "losers") ? "Losers final" : `Losers round ${m.round}`;
  }
  if (m.bracket === "luckyLoser") return LUCKY_LOSER_NAME;
  return m.bracket === "final" ? "Final" : "Reset";
}

/**
 * The rounds in the order the evening plays them (the engine's order: every
 * match after the ones that feed it). The reset only appears when playable;
 * lucky-loser match last when on (a placeholder until two players are out).
 */
export function roundGroups(view: TournamentDisplayView): RoundGroup[] {
  const fixedPossible = fixedMatchPossibilities(view.matches);
  const groups: RoundGroup[] = [];
  const byKey = new Map<string, RoundGroup>();
  const add = (key: string, code: string, name: string): RoundGroup => {
    const group = { key, code, name, matches: [] };
    groups.push(group);
    byKey.set(key, group);
    return group;
  };
  for (const m of view.matches) {
    if (m.bracket === "reset" && !view.tournament.grandFinalReset) continue;
    if (m.bracket === "luckyLoser") continue;
    if (isByeMatchHidden(m)) continue;
    if ((m.bracket === "winners" || m.bracket === "losers") && !fixedPossible.get(m.id)?.playable) continue;
    const key = groupKey(m);
    const group = byKey.get(key) ?? add(key, key, roundName(m, view));
    group.matches.push(m);
  }
  const lucky = luckyLoserMatchView(view);
  if (lucky) add("LL", "LL", LUCKY_LOSER_NAME).matches.push(lucky);
  return groups;
}

/**
 * Losses a player has going into a match, fixed by where it sits: 0 in the
 * winners bracket, 1 in the losers bracket, 0 and 1 in the final, 1 and 1 in
 * the reset. The lucky-loser match is between two players already out: 2
 * (shown as Out).
 */
export function lossesGoingIn(m: Pick<MatchView, "bracket">, side: 0 | 1): number {
  if (m.bracket === "winners") return 0;
  if (m.bracket === "luckyLoser") return 2;
  if (m.bracket === "final") return side;
  return 1;
}

type Source = { matchId: string; take: "winner" | "loser" };

/** For each match, which match (and which of its players) feeds each slot. */
export function slotSources(matches: MatchView[]): Map<string, [Source | null, Source | null]> {
  const map = new Map<string, [Source | null, Source | null]>();
  for (const m of matches) map.set(m.id, [null, null]);
  for (const m of matches) {
    const toWinner = m.winnerTo && map.get(m.winnerTo.matchId);
    if (m.winnerTo && toWinner) toWinner[m.winnerTo.side] = { matchId: m.id, take: "winner" };
    const toLoser = m.loserTo && map.get(m.loserTo.matchId);
    if (m.loserTo && toLoser) toLoser[m.loserTo.side] = { matchId: m.id, take: "loser" };
  }
  return map;
}

export type MatchRow =
  | {
      kind: "player";
      player: PlayerRef;
      /** Losses going into the match. */
      losses: number;
      result: "won" | "lost" | null;
      score: number | null;
      /** For the loser of a played match: out, or where they went ("L2-2" or "R"). */
      after: "out" | string | null;
      /** A bye: the player goes through without playing. */
      bye: boolean;
    }
  | { kind: "pending"; text: string; ref: string | null }
  | { kind: "note"; text: string };

function pendingRow(
  m: MatchView,
  side: 0 | 1,
  sources: Map<string, [Source | null, Source | null]>,
  possible: Map<string, MatchPossibility>,
): MatchRow {
  if (m.players[side] === "bye") return { kind: "pending", text: "Bye", ref: null };
  const src = sources.get(m.id)?.[side] ?? null;
  if (src) {
    const upstream = possible.get(src.matchId);
    if (m.bracket === "winners" && src.take === "winner" && upstream?.winner && !upstream.playable) return { kind: "pending", text: "Advances by bye", ref: null };
    return { kind: "pending", text: `${src.take === "winner" ? "Winner" : "Loser"} of ${src.matchId}`, ref: src.matchId };
  }
  if (m.bracket === "final") return { kind: "pending", text: "Losers-side winner", ref: null };
  return { kind: "pending", text: "To be decided", ref: null };
}

export const LUCKY_LOSER_PLACEHOLDER = "First two players knocked out";

/** The rows of a match box or card. */
export function matchRows(m: MatchView, view: TournamentDisplayView, sources: Map<string, [Source | null, Source | null]>): MatchRow[] {
  const possible = fixedMatchPossibilities(view.matches);
  if (m.status === "skipped") {
    if (isOwnSkip(view, m.id)) {
      const [a, b] = m.players;
      return [{ kind: "note", text: a && a !== "bye" && b && b !== "bye" ? `${a.name} v ${b.name}: drawn.` : "Drawn." }];
    }
    const final = view.matches.find((x) => x.bracket === "final");
    const winner = final && final.winner !== null ? final.players[final.winner] : null;
    return [{ kind: "note", text: winner && winner !== "bye" ? `Not needed: ${winner.name} won the final unbeaten.` : "Not needed." }];
  }
  if (m.bracket === "luckyLoser" && m.status === "waiting") {
    return [{ kind: "note", text: LUCKY_LOSER_PLACEHOLDER }];
  }
  if (m.bracket === "reset" && m.status === "waiting") {
    return [{ kind: "note", text: "Played only if the losers-side winner wins the final." }];
  }
  if (m.status === "bye") {
    const side = m.players.findIndex((p) => p !== null && p !== "bye");
    const player = side < 0 ? null : m.players[side];
    if (!player || player === "bye") return [{ kind: "note", text: "Empty (two byes)" }];
    return [{ kind: "player", player, losses: lossesGoingIn(m, side as 0 | 1), result: null, score: null, after: null, bye: true }];
  }
  return ([0, 1] as const).map((side): MatchRow => {
    const player = m.players[side];
    if (player === null || player === "bye") return pendingRow(m, side, sources, possible);
    const losses = lossesGoingIn(m, side);
    const source = sources.get(m.id)?.[side];
    const sourceMatch = source ? view.matches.find((sourceMatch) => sourceMatch.id === source.matchId) : undefined;
    const sourcePossibility = source ? possible.get(source.matchId) : undefined;
    const arrivedByBye = m.bracket === "winners" && source !== null && source !== undefined && (sourceMatch?.status === "bye" || (source.take === "winner" && sourcePossibility?.winner === true && sourcePossibility.playable === false));
    if (m.status !== "done" || m.winner === null) {
      return { kind: "player", player, losses, result: null, score: null, after: null, bye: arrivedByBye };
    }
    const won = m.winner === side;
    let after: string | null = null;
    if (!won && m.bracket !== "luckyLoser") {
      const out = losses + 1 >= 2 || m.bracket === "reset" || (m.bracket === "final" && !m.loserTo);
      after = out ? "out" : m.loserTo ? m.loserTo.matchId : "Losers";
    }
    return { kind: "player", player, losses, result: won ? "won" : "lost", score: m.scores?.[side] ?? null, after, bye: arrivedByBye };
  });
}

/**
 * "6 of 14 played": real bracket matches only (byes never count); the reset
 * counts once it's on. The lucky-loser match is never in it: `luckyLoserPlayed`
 * says whether it's played (null when the setting is off).
 */
export function playedSummary(view: TournamentDisplayView): { played: number; total: number; luckyLoserPlayed: boolean | null } {
  const played = view.matches.filter((m) => m.status === "done" && m.bracket !== "luckyLoser").length;
  const reset = view.matches.find((m) => m.bracket === "reset");
  const resetOn = reset !== undefined && (reset.status === "ready" || reset.status === "done");
  const lucky = view.tournament.luckyLoser ? view.matches.some((m) => m.bracket === "luckyLoser" && m.status === "done") : null;
  const total = view.matches.filter((match) => match.bracket !== "luckyLoser" && match.status !== "bye" && match.status !== "skipped" && !(match.bracket === "reset" && match.status === "waiting")).length;
  return { played, total: total || 2 * view.players.length - 2 + (resetOn ? 1 : 0), luckyLoserPlayed: lucky };
}

export interface Places {
  champion: PlayerRef;
  /** "Unbeaten · won the final 7–3 against Reza". */
  line: string;
  /** Standings places 2–4, including all players who share a place. */
  places: { label: string; player: PlayerRef; tied: boolean }[];
}

/** The champion card: the champion, how they won, and the next standings places. */
export function finishingPlaces(view: TournamentDisplayView): Places | null {
  const champion = view.champion;
  if (!champion) return null;
  const done = view.matches.filter((m) => m.status === "done" && m.winner !== null && m.bracket !== "luckyLoser").sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const lossCount = new Map<number, number>();
  const outAt = new Map<number, number>();
  done.forEach((m, order) => {
    const loser = m.players[1 - m.winner!];
    if (!loser || loser === "bye") return;
    const n = (lossCount.get(loser.index) ?? 0) + 1;
    lossCount.set(loser.index, n);
    const out = n >= 2 || m.bracket === "reset" || (m.bracket === "final" && !m.loserTo);
    if (out) outAt.set(loser.index, order);
  });
  const byIndex = new Map(view.players.map((p) => [p.index, p]));
  const labels = new Map([[2, "Runner-up"], [3, "3rd"], [4, "4th"]]);
  const standings = view.standings.filter((row) => labels.has(row.place)).sort((a, b) => a.place - b.place || a.player - b.player);
  const tiedPlaces = new Set(standings.filter((row) => standings.some((other) => other.player !== row.player && other.place === row.place)).map((row) => row.place));
  const places = standings.map((row) => ({ label: labels.get(row.place)!, player: { index: row.player, name: byIndex.get(row.player)?.name ?? "" }, tied: tiedPlaces.has(row.place) }));

  const decider = [...done].reverse().find((m) => m.bracket === "reset" || m.bracket === "final");
  const unbeaten = (lossCount.get(champion.index) ?? 0) === 0;
  let how = "won the tournament";
  if (decider) {
    const side = decider.winner!;
    const other = decider.players[1 - side];
    const score = decider.scores ? ` ${decider.scores[side]}–${decider.scores[1 - side]}` : "";
    const against = other && other !== "bye" ? ` against ${other.name}` : "";
    how = `won the ${decider.bracket === "reset" ? "reset" : "final"}${score}${against}`;
  }
  return { champion, line: `${unbeaten ? "Unbeaten · " : ""}${how}`, places };
}

/** The names typed in a players box: one per line, trimmed, blank lines dropped. */
export function parsePlayerLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/** The first name typed twice (case-insensitive), or null. */
export function duplicateName(names: string[]): string | null {
  const seen = new Set<string>();
  for (const name of names) {
    const key = name.toLocaleLowerCase();
    if (seen.has(key)) return name;
    seen.add(key);
  }
  return null;
}
