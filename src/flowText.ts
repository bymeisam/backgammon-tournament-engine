// Text and grouping for the redesigned tournament screens (tabs What's on,
// By losses, Results, Chart and Report): slot wording ("winner of Ali vs Sara"),
// byes, special match names, the sections each match sits in, the one badge
// per row, a player's "what's next" and the result sheet's sentence.
// Pure (no DB, no React) and built on TournamentDisplayView, so the public
// page (/t/[token]) can use all of it. No match ids appear in any string.
// Wording: "No losses" / "1 loss", never "winners/losers bracket".
// See reports/2026-10-22-tournament-flow-redesign.md § 8.1, § 10.1, § 15.1,
// § 16.3 and § 17.3.

import {
  fixedBracketMatches,
  isByeMatchHidden,
  LUCKY_LOSER_NAME,
  luckyLoserMatchView,
  slotSources,
} from "./display";
import type { MatchView, PlayerRef, SlotView, TournamentDisplayView } from "./types";
import type { MatchAction } from "./doubleElimination.engine";

type Source = { matchId: string; take: "winner" | "loser" };
type Sources = Map<string, [Source | null, Source | null]>;

const isPlayer = (s: SlotView | undefined): s is PlayerRef => s !== null && s !== undefined && s !== "bye";
const matchOrdinal = (view: TournamentDisplayView, match: MatchView): number => view.matches.filter((candidate) => candidate.bracket === match.bracket).findIndex((candidate) => candidate.id === match.id) + 1;

/** Numbered boxes in the same sequence used by the tournament chart. */
export function chartMatchNumbers(view: TournamentDisplayView): Map<string, number> {
  const byRoundAndPosition = (matches: MatchView[]) => matches.sort((a, b) => a.round - b.round || a.position - b.position);
  const playable = (bracket: MatchView["bracket"]) => view.matches.filter((match) => match.bracket === bracket && match.status !== "skipped" && match.status !== "bye");
  const bMatchId = view.stageFinals.bMatch;
  const winnersFirstRound = view.matches.filter((match) => match.bracket === "winners" && match.round === 1 && match.status !== "bye").sort((a, b) => a.position - b.position);
  const winnersLaterRounds = byRoundAndPosition(fixedBracketMatches(view, "winners").filter((match) => match.round > 1 && match.status !== "skipped" && match.status !== "bye"));
  const winners = [...winnersFirstRound, ...winnersLaterRounds];
  const drawnOneLoss = fixedBracketMatches(view, "losers").filter((match) => !isByeMatchHidden(match) && match.status !== "skipped");
  const oneLoss = byRoundAndPosition(drawnOneLoss.filter((match) => match.id !== bMatchId));
  const bMatch = bMatchId ? drawnOneLoss.find((match) => match.id === bMatchId) : undefined;
  const final = playable("final");
  const reset = view.tournament.grandFinalReset ? playable("reset") : [];
  const luckyLoser = luckyLoserMatchView(view);
  const sequence = [...winners, ...oneLoss, ...(bMatch ? [bMatch] : []), ...final, ...reset, ...(luckyLoser && luckyLoser.status !== "skipped" ? [luckyLoser] : [])];
  return new Map([...new Set(sequence.map((match) => match.id))].map((id, index) => [id, index + 1]));
}

// ---------------------------------------------------------------------------
// Tabs and sections

export const FLOW_TABS = ["chart", "whatsOn", "byLosses", "results", "report"] as const;
export type FlowTab = (typeof FLOW_TABS)[number];
export const FLOW_TAB_LABELS: Record<FlowTab, string> = { whatsOn: "What's on", byLosses: "By losses", results: "Results", chart: "Chart", report: "Report" };

export type WhatsOnSection = "playingNow" | "waiting" | "out";
export type ByLossesSection = "noLosses" | "oneLoss" | "luckyLoser" | "out";
export const SECTION_LABELS: Record<WhatsOnSection | ByLossesSection, string> = {
  playingNow: "Playing now",
  waiting: "Waiting",
  out: "Out",
  noLosses: "No losses yet",
  oneLoss: "1 loss",
  luckyLoser: LUCKY_LOSER_NAME,
};

export type TournamentTagKind =
  | "playing" | "waiting" | "bye" | "noLosses" | "oneLoss" | "luckyLoser" | "out" | "outPlayer"
  | "final" | "unbeatenFinal" | "oneLossFinal" | "decidingMatch"
  | "firstPlace" | "jointFirstPlace" | "secondPlace" | "thirdPlace" | "otherPlace" | "jointOtherPlace";
export interface TournamentTag { text: string; kind: TournamentTagKind }

function specialMatchTag(name: string): TournamentTag | null {
  const kinds: Record<string, TournamentTagKind> = {
    [UNBEATEN_FINAL]: "unbeatenFinal",
    [ONE_LOSS_FINAL]: "oneLossFinal",
    [FINAL]: "final",
    [DECIDING_MATCH]: "decidingMatch",
    [LUCKY_LOSER_NAME]: "luckyLoser",
  };
  const kind = kinds[name];
  return kind ? { text: name, kind } : null;
}

export function placeTagKind(place: number, joint: boolean): TournamentTagKind {
  if (place === 1) return joint ? "jointFirstPlace" : "firstPlace";
  if (place === 2) return "secondPlace";
  if (place === 3) return "thirdPlace";
  return joint ? "jointOtherPlace" : "otherPlace";
}

// ---------------------------------------------------------------------------
// Match names

export const UNBEATEN_FINAL = "Unbeaten final";
export const ONE_LOSS_FINAL = "One-loss final";
export const ONE_LOSS_SEMI = "One-loss semi";
export const FINAL = "Final";
export const DECIDING_MATCH = "Deciding match";

/**
 * The special name of a match, or null for an ordinary one: the Unbeaten final
 * (last no-losses round), the One-loss final (the last one-loss match), the Final, the Deciding match
 * (only with the reset on) and Lucky loser.
 */
export function specialMatchName(m: Pick<MatchView, "id" | "bracket" | "round">, view: TournamentDisplayView): string | null {
  if (m.bracket === "winners") {
    const last = view.matches.reduce((max, x) => (x.bracket === "winners" && x.round > max ? x.round : max), 0);
    return m.round === last ? UNBEATEN_FINAL : null;
  }
  if (m.bracket === "losers") return view.stageFinals.bMatch === m.id ? ONE_LOSS_FINAL : null;
  if (m.bracket === "final") return FINAL;
  if (m.bracket === "reset") return view.tournament.grandFinalReset ? DECIDING_MATCH : null;
  return LUCKY_LOSER_NAME;
}

// ---------------------------------------------------------------------------
// Knockouts

export interface Knockout {
  player: PlayerRef;
  /** The match that put them out (their last loss), or null when they went out without one. */
  match: MatchView | null;
}

function bracketLossMatches(view: TournamentDisplayView, player: number, excludeMatchId?: string): MatchView[] {
  return view.matches.filter(
    (m) =>
      m.id !== excludeMatchId && m.status === "done" && m.bracket !== "luckyLoser" && m.winner !== null &&
      m.players.some((p) => isPlayer(p) && p.index === player) && !(isPlayer(m.players[m.winner]) && (m.players[m.winner] as PlayerRef).index === player),
  );
}

/**
 * Players out (two losses, or the champion is known and it isn't them), in
 * the order they went out: by the seq of their last loss, as the engine
 * orders the lucky-loser pair and the finishing places.
 */
export function knockoutOrder(view: TournamentDisplayView, excludeMatchId?: string): Knockout[] {
  const champion = excludeMatchId === "F" || excludeMatchId === "R" ? null : view.champion;
  const out: { ko: Knockout; seq: number }[] = [];
  for (const p of view.players) {
    const lost = bracketLossMatches(view, p.index, excludeMatchId);
    const isOut = champion ? champion.index !== p.index : lost.length >= 2;
    if (!isOut) continue;
    const last = lost.reduce<MatchView | null>((best, m) => (best === null || (m.seq ?? 0) > (best.seq ?? 0) ? m : best), null);
    out.push({ ko: { player: { index: p.index, name: p.name }, match: last }, seq: last?.seq ?? 0 });
  }
  return out.sort((a, b) => a.seq - b.seq).map((x) => x.ko);
}

/** Whether the player is (or will be) in the lucky-loser match: one of the first two out, with lucky loser on. */
function inLuckyLoser(view: TournamentDisplayView, player: number): boolean {
  if (!view.tournament.luckyLoser) return false;
  const real = view.matches.find((m) => m.bracket === "luckyLoser");
  if (real?.players.some((p) => isPlayer(p) && p.index === player)) return true;
  const engine = view.vanillaChartState;
  if (engine && (engine.luckyLoserFirstOut === player || engine.matches.find((match) => match.id === "LL")?.slots.some((slot) => slot === player))) return true;
  return knockoutOrder(view).slice(0, 2).some((k) => k.player.index === player);
}

/**
 * The lucky-loser match as the screens show it: the real match once it
 * exists, else the placeholder with the first player out already in slot 0.
 * Null when lucky loser is off.
 */
export function luckyLoserFlowMatch(view: TournamentDisplayView): MatchView | null {
  const m = luckyLoserMatchView(view);
  if (!m) return null;
  if (view.matches.some((x) => x.bracket === "luckyLoser") && m.players.some(isPlayer)) return m;
  const first = knockoutOrder(view)[0]?.player ?? null;
  return { ...m, players: [first, null] };
}

// ---------------------------------------------------------------------------
// Slot wording

export type FlowSlot =
  | {
      kind: "player";
      player: PlayerRef;
      /** A no-losses-side bye: they arrived by bye and their opponent isn't known yet. */
      bye: boolean;
    }
  | {
      kind: "pending";
      /** Row wording: "winner of Ali vs Sara", "the first player knocked out". */
      text: string;
      /** Sentence wording, after "plays": "the winner of Ali vs Sara". */
      phrase: string;
    };

const pending = (text: string, phrase = text.startsWith("the ") ? text : `the ${text}`): FlowSlot => ({ kind: "pending", text, phrase });

export const FIRST_KNOCKED_OUT = "the first player knocked out";
export const NEXT_KNOCKED_OUT = "the next player knocked out";

function specialMatchLabel(match: MatchView, view: TournamentDisplayView): string | null {
  const special = specialMatchName(match, view);
  if (special === UNBEATEN_FINAL) return "the no-loss final";
  if (special === ONE_LOSS_FINAL) return "the one-loss final";
  if (special === FINAL) return "the final";
  if (special === DECIDING_MATCH) return "the deciding match";
  if (special === LUCKY_LOSER_NAME) return "the lucky-loser match";
  return null;
}

/** The short box/label name for a match, shared by the chart, actions and sheets. */
export function matchName(view: TournamentDisplayView, match: MatchView): string {
  const special = specialMatchLabel(match, view);
  if (special) return special;
  const [a, b] = match.players;
  if (isPlayer(a) && isPlayer(b)) return `${a.name} vs ${b.name}`;
  return `match ${chartMatchNumbers(view).get(match.id) ?? matchOrdinal(view, match)}`;
}

/** The sheet title favors the actual matchup; special names stay in its meta line. */
export function resultSheetHeading(view: TournamentDisplayView, match: MatchView): string {
  const [a, b] = match.players;
  if (isPlayer(a) && isPlayer(b)) return `${a.name} vs ${b.name}`;
  return resultSheetSpecialName(view, match) ?? `Match ${chartMatchNumbers(view).get(match.id) ?? matchOrdinal(view, match)}`;
}

function resultSheetSpecialName(view: TournamentDisplayView, match: MatchView): string | null {
  return view.stageFinals.losers === match.id ? ONE_LOSS_SEMI : specialMatchName(match, view);
}

/** Keep the numbered context and match format below the title without repeating it. */
export function resultSheetMeta(view: TournamentDisplayView, match: MatchView, length: number | null): string {
  const [a, b] = match.players;
  const hasPlayers = isPlayer(a) && isPlayer(b);
  const number = chartMatchNumbers(view).get(match.id);
  const special = resultSheetSpecialName(view, match);
  return [
    (hasPlayers || special) && number !== undefined ? `Match ${number}` : null,
    hasPlayers ? special : null,
    length !== null ? `${length}-point match` : null,
  ].filter(Boolean).join(" · ");
}

/** "winner of Ali vs Sara", "winner of Reza's match", or a named stage match. */
function feederText(view: TournamentDisplayView, f: MatchView, take: "winner" | "loser"): string {
  const base = matchName(view, f);
  return `${take} of ${base}`;
}

/**
 * The real feeder of a slot: hidden one-loss bye matches are followed back
 * through their one non-bye slot. Null when nobody can arrive (all byes);
 * a player when the chain already holds one.
 */
function resolveFeeder(view: TournamentDisplayView, sources: Sources, src: Source | null): { match: MatchView; take: "winner" | "loser" } | PlayerRef | null {
  let cur = src;
  for (let guard = 0; cur && guard <= view.matches.length; guard++) {
    const f = view.matches.find((m) => m.id === cur!.matchId);
    if (!f) return null;
    if (f.status === "bye" && cur.take === "loser") return null;
    if (cur.take === "winner" && isByeMatchHidden(f)) {
      const real = ([0, 1] as const).filter((side) => f.players[side] !== "bye");
      if (real.length !== 1) return { match: f, take: cur.take };
      const slot = f.players[real[0]];
      if (isPlayer(slot)) return slot;
      cur = sources.get(f.id)?.[real[0]] ?? null;
      continue;
    }
    return { match: f, take: cur.take };
  }
  return null;
}

/** Whether the player in this no-losses slot arrived by bye (their round-1 match was a bye). */
function arrivedByBye(view: TournamentDisplayView, sources: Sources, m: MatchView, side: 0 | 1): boolean {
  if (m.bracket !== "winners") return false;
  const src = sources.get(m.id)?.[side];
  if (!src) return false;
  return view.matches.find((x) => x.id === src.matchId)?.status === "bye";
}

function slotWith(view: TournamentDisplayView, sources: Sources, m: MatchView, side: 0 | 1): FlowSlot {
  const player = m.players[side];
  if (isPlayer(player)) {
    const otherPending = m.players[1 - side] === null;
    return { kind: "player", player, bye: otherPending && m.status !== "done" && arrivedByBye(view, sources, m, side) };
  }
  if (m.bracket === "luckyLoser") return pending(side === 0 ? FIRST_KNOCKED_OUT : NEXT_KNOCKED_OUT);
  const source = sources.get(m.id)?.[side] ?? null;
  const fed = resolveFeeder(view, sources, source);
  if (fed === null) return source ? pending("no player advances", "no player advances") : pending("to be decided", "a player still to be decided");
  if ("index" in fed) return { kind: "player", player: fed, bye: false };
  return pending(feederText(view, fed.match, fed.take));
}

/**
 * One slot as the screens word it: the player (with the no-losses bye flag),
 * or where they come from ("winner of Ali vs Sara", "loser of Reza's match",
 * "winner of the Unbeaten final", "the next player knocked out").
 */
export function slotWording(view: TournamentDisplayView, m: MatchView, side: 0 | 1): FlowSlot {
  return slotWith(view, slotSources(view.matches), m, side);
}

// ---------------------------------------------------------------------------
// Byes and the draw's first column

/** "Reza has a bye and plays the winner of Ali vs Sara" / "Nazanin is waiting, plays the loser of Mina vs Parisa". */
export function waitingSentence(name: string, phrase: string, bye: boolean): string {
  return bye ? `${name} has a bye and plays ${phrase}` : `${name} is waiting, plays ${phrase}`;
}

export type DrawStartEntry =
  | { kind: "match"; match: MatchView }
  | {
      kind: "bye";
      /** The round-1 place (a hidden bye match). */
      matchId: string;
      player: PlayerRef;
      /** The first match they play. */
      nextMatchId: string;
      /** Who they meet there: the winner of a first match, or another bye player. */
      meets: { kind: "match"; matchId: string } | { kind: "bye"; player: PlayerRef };
      /** "Reza has a bye and plays the winner of Ali vs Sara" / "Kaveh has a bye and plays Mina". */
      sentence: string;
    };

/**
 * The chart's column 1 (and the draw step), in draw order: every first match,
 * and a "Reza · Bye" place for each round-1 bye, with the first match that
 * player then meets.
 */
export function drawStart(view: TournamentDisplayView): DrawStartEntry[] {
  const round1 = view.matches.filter((m) => m.bracket === "winners" && m.round === 1).sort((a, b) => a.position - b.position);
  return round1.flatMap((m): DrawStartEntry[] => {
    if (m.status !== "bye") return [{ kind: "match", match: m }];
    const player = m.players.find(isPlayer);
    if (!player || !m.winnerTo) return [];
    const partner = round1.find((x) => x.id !== m.id && x.winnerTo?.matchId === m.winnerTo!.matchId);
    const partnerPlayer = partner?.status === "bye" ? partner.players.find(isPlayer) : undefined;
    const meets = partnerPlayer
      ? { kind: "bye" as const, player: partnerPlayer }
      : { kind: "match" as const, matchId: partner?.id ?? "" };
    const phrase = partnerPlayer ? partnerPlayer.name : partner ? `the ${feederText(view, partner, "winner")}` : "a player still to be decided";
    return [{ kind: "bye", matchId: m.id, player, nextMatchId: m.winnerTo.matchId, meets, sentence: waitingSentence(player.name, phrase, true) }];
  });
}

// ---------------------------------------------------------------------------
// Rows and sections

export interface FlowRow {
  /** The match id. */
  key: string;
  /** The match (the lucky-loser placeholder included). */
  match: MatchView | null;
  /** The By losses section it sits in (the Final and Deciding match are in noLosses, at the end). */
  group: "noLosses" | "oneLoss" | "luckyLoser";
  state: "playing" | "waiting";
  slots: [FlowSlot, FlowSlot];
  /** The special match name (Unbeaten final, One-loss final, Final, Deciding match, Lucky loser), or null. */
  name: string | null;
}

function groupOf(m: MatchView): FlowRow["group"] {
  if (m.bracket === "losers") return "oneLoss";
  if (m.bracket === "luckyLoser") return "luckyLoser";
  return "noLosses";
}

/**
 * Every live row (playing now, or waiting with one player known), in the
 * order the evening plays them. The lucky-loser row is included with nobody known yet
 * only when `includeEmptyLuckyLoser` (its own By losses section).
 */
function liveRows(view: TournamentDisplayView, includeEmptyLuckyLoser: boolean): FlowRow[] {
  const sources = slotSources(view.matches);
  const drawable = new Set([
    ...fixedBracketMatches(view, "winners").map((m) => m.id),
    ...fixedBracketMatches(view, "losers").map((m) => m.id),
  ]);
  const rows: FlowRow[] = [];
  for (const m of view.matches) {
    if (m.bracket === "luckyLoser") continue;
    if (m.status === "done" || m.status === "skipped" || m.status === "bye" || isByeMatchHidden(m)) continue;
    if ((m.bracket === "winners" || m.bracket === "losers") && !drawable.has(m.id)) continue;
    if (m.bracket === "reset" && !view.tournament.grandFinalReset) continue;
    const known = m.players.filter(isPlayer).length;
    if (m.status !== "ready" && known !== 1) continue;
    rows.push({
      key: m.id,
      match: m,
      group: groupOf(m),
      state: m.status === "ready" ? "playing" : "waiting",
      slots: [slotWith(view, sources, m, 0), slotWith(view, sources, m, 1)],
      name: specialMatchName(m, view),
    });
  }
  const lucky = luckyLoserFlowMatch(view);
  if (lucky && lucky.status !== "done") {
    const known = lucky.players.filter(isPlayer).length;
    if (lucky.status === "ready" || known > 0 || includeEmptyLuckyLoser) {
      rows.push({
        key: lucky.id,
        match: lucky,
        group: "luckyLoser",
        state: lucky.status === "ready" ? "playing" : "waiting",
        slots: [slotWith(view, sources, lucky, 0), slotWith(view, sources, lucky, 1)],
        name: LUCKY_LOSER_NAME,
      });
    }
  }
  return rows;
}

export interface OutRow {
  player: PlayerRef;
  /** "Sara lost to Kaveh 3–7", or "Sara lost to Kaveh" with no score, or "Sara is out" with no losing match. */
  text: string;
  /** "Lucky loser" when they're in (or waiting for) the lucky-loser match, else null. */
  badge: string | null;
  /** Lab only: the finishing place from the vanilla engine. */
  placeLabel?: string;
}

/** The Out list, in knockout order. */
export function outRows(view: TournamentDisplayView): OutRow[] {
  const placeByPlayer = new Map(view.standings.map((standing) => [standing.player, standing.place]));
  const rows = knockoutOrder(view).map(({ player, match }, index) => {
    let text = `${player.name} is out`;
    if (match && match.winner !== null) {
      const w = match.players[match.winner];
      const lostSide = (1 - match.winner) as 0 | 1;
      const score = match.scores ? ` ${match.scores[lostSide]}–${match.scores[match.winner]}` : "";
      text = match.walkover ? `${player.name} is out (walkover)` : `${player.name} lost to ${isPlayer(w) ? w.name : "?"}${score}`;
    }
    const place = placeByPlayer.get(player.index);
    const placeLabel = place === undefined ? null : `${view.standings.filter((standing) => standing.place === place).length > 1 ? "Joint " : ""}${ordinalPlace(place)}`;
    return { player, text, badge: inLuckyLoser(view, player.index) ? LUCKY_LOSER_NAME : null, ...(placeLabel ? { placeLabel } : {}), place, index };
  });
  return rows.sort((a, b) => a.place !== undefined && b.place !== undefined ? b.place - a.place || a.index - b.index : a.index - b.index)
    .map(({ player, text, badge, placeLabel }) => ({ player, text, badge, ...(placeLabel ? { placeLabel } : {}) }));
}

function ordinalPlace(place: number): string {
  const remainder100 = place % 100;
  const suffix = remainder100 >= 11 && remainder100 <= 13 ? "th" : place % 10 === 1 ? "st" : place % 10 === 2 ? "nd" : place % 10 === 3 ? "rd" : "th";
  return `${place}${suffix}`;
}

/** What's on: Playing now and Waiting (one player known). */
export function whatsOnSections(view: TournamentDisplayView): { playingNow: FlowRow[]; waiting: FlowRow[] } {
  const rows = liveRows(view, false);
  return { playingNow: rows.filter((r) => r.state === "playing"), waiting: rows.filter((r) => r.state === "waiting") };
}

/**
 * By losses: No losses yet (the Unbeaten final, Final and Deciding match at
 * the end), 1 loss, Lucky loser (the live lucky-loser row, empty once
 * played). Played matches are in Results only.
 */
export function byLossesSections(view: TournamentDisplayView): { noLosses: FlowRow[]; oneLoss: FlowRow[]; luckyLoser: FlowRow[]; outCount: number } {
  const rows = liveRows(view, true);
  const noLosses = rows.filter((r) => r.group === "noLosses");
  const late = (r: FlowRow): boolean => r.match?.bracket === "final" || r.match?.bracket === "reset" || r.name === UNBEATEN_FINAL;
  return {
    noLosses: [...noLosses.filter((r) => !late(r)), ...noLosses.filter(late)],
    oneLoss: rows.filter((r) => r.group === "oneLoss"),
    luckyLoser: rows.filter((r) => r.group === "luckyLoser"),
    outCount: outRows(view).length,
  };
}

export interface ResultRow {
  match: MatchView;
  /** "Ali beat Sara 7–4", "Ali beat Sara", "Ali and Sara drew", or "Walkover: Ali goes through". */
  text: string;
  /** Rule 1 only: the special match name, or null. */
  badge: TournamentTag | null;
  /** Players eliminated by this result, in knockout order. */
  outPlayers: TournamentTag[];
}

/** Results: every played match, newest first. */
export function resultRows(view: TournamentDisplayView): ResultRow[] {
  const knockedOutByMatch = new Map<string, string[]>();
  for (const { player, match } of knockoutOrder(view)) {
    if (!match) continue;
    const names = knockedOutByMatch.get(match.id) ?? [];
    names.push(player.name);
    knockedOutByMatch.set(match.id, names);
  }
  return view.matches
    .filter((m) => m.status === "done")
    .sort((a, b) => (b.seq ?? 0) - (a.seq ?? 0))
    .map((m) => ({
      match: m,
      text: resultText(m, view),
      badge: specialMatchName(m, view) ? specialMatchTag(specialMatchName(m, view)!) : null,
      outPlayers: (knockedOutByMatch.get(m.id) ?? []).map((name) => ({ text: `${name} out`, kind: "outPlayer" as const })),
    }));
}

type MatchLengths = Pick<TournamentDisplayView["tournament"], "matchLength" | "losersMatchLength" | "luckyLoserMatchLength">;

/** Score from one player's viewpoint, or the applicable match length when no score was recorded. */
export function playedMatchSuffix(m: MatchView, side: 0 | 1, lengths: MatchLengths): string {
  if (m.scores) return `${m.scores[side]}–${m.scores[1 - side]}`;
  const length = m.bracket === "losers" ? lengths.losersMatchLength
    : m.bracket === "luckyLoser" ? lengths.luckyLoserMatchLength
    : lengths.matchLength;
  return length === null ? "" : `${length}-pt`;
}

const WALKOVER_PREFIX = "Walkover: ";

/** A played match as one line: "Ali beat Sara 7–4", with bracket length if no score was recorded; a walkover is "Walkover: Ali goes through". */
export function resultText(m: MatchView, view: TournamentDisplayView): string {
  const name = (p: SlotView): string => (isPlayer(p) ? p.name : "?");
  if (m.winner === null) return `${name(m.players[0])} and ${name(m.players[1])} drew`;
  if (m.walkover) return `${WALKOVER_PREFIX}${name(m.players[m.winner])} goes through`;
  const l = (1 - m.winner) as 0 | 1;
  const suffix = playedMatchSuffix(m, m.winner, view.tournament);
  const score = suffix ? ` ${suffix}` : "";
  return `${name(m.players[m.winner])} beat ${name(m.players[l])}${score}`;
}

export interface PlayerReport { player: PlayerRef; wins: number; losses: number; out: boolean; placeLabel?: string; tag?: TournamentTag; lines: { match: MatchView; text: string }[] }

/** Completed decisive matches, presented in each player's viewpoint. */
export function buildTournamentReport(view: TournamentDisplayView): PlayerReport[] {
  const byPlayer = new Map<number, PlayerReport>();
  const knockedOut = new Set(knockoutOrder(view).map(({ player }) => player.index));
  const placeByPlayer = new Map(view.standings.map(({ player, place }) => [player, place]));
  for (const player of view.players) {
    const place = placeByPlayer.get(player.index);
    const joint = place !== undefined && view.standings.filter((standing) => standing.place === place).length > 1;
    const placeLabel = place === undefined ? undefined : `${joint ? "Joint " : ""}${ordinalPlace(place)}`;
    const tag = placeLabel
      ? { text: placeLabel, kind: placeTagKind(place!, joint) }
      : knockedOut.has(player.index) ? { text: "Out", kind: "out" as const } : undefined;
    byPlayer.set(player.index, { player: { index: player.index, name: player.name }, wins: 0, losses: 0, out: knockedOut.has(player.index), ...(placeLabel ? { placeLabel } : {}), ...(tag ? { tag } : {}), lines: [] });
  }
  const matches = view.matches.filter((m) => m.status === "done" && m.winner !== null && m.players.every(isPlayer)).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  for (const match of matches) {
    const winnerSide = match.winner as 0 | 1;
    for (const side of [0, 1] as const) {
      const player = match.players[side] as PlayerRef;
      const opponent = match.players[1 - side] as PlayerRef;
      const report = byPlayer.get(player.index);
      if (!report) continue;
      const won = side === winnerSide;
      if (match.walkover) {
        // Rules § 9: listed, but not a win or a loss in the counts.
        report.lines.push({ match, text: won ? `went through against ${opponent.name} (walkover)` : `gave a walkover to ${opponent.name}` });
        continue;
      }
      const suffix = playedMatchSuffix(match, side, view.tournament);
      report[won ? "wins" : "losses"]++;
      report.lines.push({ match, text: `${won ? "beat" : "lost to"} ${opponent.name}${suffix ? ` ${suffix}` : ""}` });
    }
  }
  const report = [...byPlayer.values()].filter((p) => p.lines.length);
  return report.sort((a, b) => view.tournament.status === "finished" && a.placeLabel && b.placeLabel
    ? (placeByPlayer.get(a.player.index)! - placeByPlayer.get(b.player.index)!) || a.player.name.localeCompare(b.player.name)
    : b.wins - a.wins || a.losses - b.losses || a.player.name.localeCompare(b.player.name));
}

/** Why a result can't be undone yet (#429): "Undo Ali vs Sara first." names the player's next recorded match. */
export function undoBlockedText(view: TournamentDisplayView, blockedBy: string[]): string {
  const match = view.matches.find((item) => item.id === blockedBy[0]);
  return `Undo ${match ? matchName(view, match) : "the later result"} first.`;
}

/**
 * Why a write on this match is refused under § 8 (#430), from the view's
 * matchActions, or null when the match's action is `kind`. "open" writes
 * (enter a result, Not played) on a finished match: "Undo it first."; on a
 * locked one: "Undo <that match> first."
 */
export function actionRefusal(view: TournamentDisplayView, matchId: string, kind: "open" | "undo"): string | null {
  const action = view.matchActions[matchId];
  if (!action || action.kind === kind) return null;
  if (action.kind === "locked" && action.blockedBy.length) return undoBlockedText(view, action.blockedBy);
  if (kind === "open") return "Undo it first.";
  return action.kind === "open" ? "Nothing to undo on this match." : undoBlockedText(view, []);
}

/** The notice after a save or an undo: "Saved: Ali beat Sara 7–4." / "Undone: Ali beat Sara." / "Saved walkover: Ali goes through." */
export function resultNotice(kind: "saved" | "undone", text: string): string {
  const verb = kind === "saved" ? "Saved" : "Undone";
  if (text.startsWith(WALKOVER_PREFIX)) return `${verb} walkover: ${text.slice(WALKOVER_PREFIX.length)}.`;
  return `${verb}: ${text}.`;
}

/**
 * The word a result opener leads with (§ 8, #430), from the view's
 * matchActions: "Enter" for an open match, "Undo" for the last finished one,
 * "View" for a locked one. The chart says "Undo the draw" for an undoable
 * skipped match (#431: a skipped match shows as a draw) and "Draw" for an undoable drawn semi (`skipped` / `drawnSemi`).
 */
export function matchActionVerb(action: MatchAction | undefined, opts: { skipped?: boolean; drawnSemi?: boolean } = {}): "Enter" | "Undo" | "View" | "Undo the draw" | "Draw" {
  if (!action || action.kind === "open") return "Enter";
  if (action.kind === "locked") return "View";
  return opts.drawnSemi ? "Draw" : opts.skipped ? "Undo the draw" : "Undo";
}

/**
 * A live row's one badge, the first that applies:
 *   1. its special match name, unless the section already says it (Lucky loser in the luckyLoser section);
 *   2. "Bye";
 *   3. the other tab's group: on What's on "No losses" / "1 loss", on By losses "Playing" / "Waiting".
 */
export function rowBadge(row: FlowRow, section: Exclude<WhatsOnSection | ByLossesSection, "out">): TournamentTag | null {
  if (row.name && !(section === "luckyLoser" && row.name === LUCKY_LOSER_NAME)) return specialMatchTag(row.name);
  if (row.slots.some((s) => s.kind === "player" && s.bye)) return { text: "Bye", kind: "bye" };
  if (section === "playingNow" || section === "waiting") {
    if (row.group === "noLosses") return { text: "No losses", kind: "noLosses" };
    if (row.group === "oneLoss") return { text: "1 loss", kind: "oneLoss" };
    return null;
  }
  return row.state === "playing" ? { text: "Playing", kind: "playing" } : { text: "Waiting", kind: "waiting" };
}

// ---------------------------------------------------------------------------
// A player's "what's next"

export type PlayerNextKind = "playing" | "waiting" | "out" | "outLuckyLoser" | "won";

/** For one player: playing now, waiting (with who they'll play), out, out but in the lucky-loser match, or won. */
export function playerNext(view: TournamentDisplayView, playerIndex: number): { kind: PlayerNextKind; text: string } {
  const p = view.players.find((x) => x.index === playerIndex);
  const name = p?.name ?? "?";
  if (view.champion?.index === playerIndex) return { kind: "won", text: `${name} won the tournament.` };
  const has = (m: MatchView): boolean => m.players.some((s) => isPlayer(s) && s.index === playerIndex);
  if (knockoutOrder(view).some((k) => k.player.index === playerIndex)) {
    const lucky = luckyLoserFlowMatch(view);
    if (lucky && lucky.status !== "done" && inLuckyLoser(view, playerIndex)) {
      const side = lucky.players.findIndex((s) => isPlayer(s) && s.index === playerIndex);
      const other = side === 0 ? lucky.players[1] : lucky.players[0];
      const opp = isPlayer(other) ? other.name : NEXT_KNOCKED_OUT;
      const now = lucky.status === "ready" ? " now" : "";
      return { kind: "outLuckyLoser", text: `${name} is out and plays ${opp}${now} for ${LUCKY_LOSER_NAME}.` };
    }
    return { kind: "out", text: `${name} is out.` };
  }
  const ready = view.matches.find((m) => m.status === "ready" && m.bracket !== "luckyLoser" && has(m));
  if (ready) {
    const other = ready.players.find((s) => isPlayer(s) && s.index !== playerIndex);
    return { kind: "playing", text: `${name} plays ${isPlayer(other) ? other.name : "?"} now.` };
  }
  for (const row of liveRows(view, false)) {
    if (row.state !== "waiting" || row.group === "luckyLoser") continue;
    const side = row.slots.findIndex((s) => s.kind === "player" && s.player.index === playerIndex);
    if (side < 0) continue;
    const mine = row.slots[side];
    const other = row.slots[1 - side];
    if (other.kind !== "pending" || mine.kind !== "player") continue;
    return { kind: "waiting", text: `${waitingSentence(name, other.phrase, mine.bye)}.` };
  }
  return { kind: "waiting", text: `${name} is waiting.` };
}

// ---------------------------------------------------------------------------
// The running page's tabs and rows (TournamentPage, /t/[token])

/** The tab named in the URL (`?tab=chart`), or null when missing or unknown. */
export function parseFlowTab(value: string | string[] | null | undefined): FlowTab | null {
  const v = Array.isArray(value) ? value[0] : value;
  return (FLOW_TABS as readonly string[]).includes(v ?? "") ? (v as FlowTab) : null;
}

/** With no tab in the URL: What's on on the phone, the Chart from md up. */
export function defaultFlowTab(isNarrow: boolean): FlowTab {
  return isNarrow ? "whatsOn" : "chart";
}

/**
 * A live row's two lines: the names (known players first, null for "?"), and
 * line 2, where the unknown side comes from ("winner of Kaveh vs Parisa"),
 * or null when both players are known.
 */
export function flowRowLines(row: FlowRow): { names: [string | null, string | null]; detail: string | null } {
  const known = row.slots.filter((s): s is Extract<FlowSlot, { kind: "player" }> => s.kind === "player").map((s) => s.player.name);
  const pendingText = row.slots.filter((s): s is Extract<FlowSlot, { kind: "pending" }> => s.kind === "pending").map((s) => s.text);
  return { names: [known[0] ?? null, known[1] ?? null], detail: pendingText.length > 0 ? pendingText.join(" · ") : null };
}

export const NOTHING_HERE = "Nothing to play or wait for here right now. Played matches are in Results.";
export const RESULTS_EMPTY = "No results yet. They'll appear here, newest first.";
export const OUT_EMPTY = "Nobody yet.";

/** What an empty What's on section says. */
export function whatsOnEmptyText(section: "playingNow" | "waiting", view: TournamentDisplayView): string {
  const finished = view.tournament.status === "finished";
  if (section === "playingNow") return finished ? "All done. Thanks for playing." : "Nothing to play right now.";
  return finished ? "Nobody." : "Nobody is waiting: everyone still in is playing.";
}

/** What an empty By losses section says (§ 16.2). */
export function byLossesEmptyText(section: "noLosses" | "oneLoss" | "luckyLoser", view: TournamentDisplayView): string {
  if (section === "luckyLoser") {
    if (view.matches.some((m) => m.bracket === "luckyLoser" && m.status === "done")) return "Played. See Results.";
    const firstOut = knockoutOrder(view)[0]?.player;
    return firstOut ? `${firstOut.name} plays the next player knocked out.` : "The first two players knocked out play each other. Nobody is out yet.";
  }
  if (section === "oneLoss" && !view.matches.some((m) => m.bracket === "losers" && m.status === "done") && view.tournament.status !== "finished") {
    return "Nobody here yet. You come here after your first loss.";
  }
  return NOTHING_HERE;
}

/** "7:40 pm", in the reader's local time. */
export function resultTime(iso: string): string {
  const d = new Date(iso);
  const h = d.getHours();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

/** Splits "Ali beat Sara 7–4" into the leading name (shown bold) and the rest; no lead when the text doesn't start with it. */
export function splitLeadName(text: string, name: string | null): [string, string] {
  return name && text.startsWith(name) ? [name, text.slice(name.length)] : ["", text];
}

/** The winner's name of a played match, or null for a draw. */
export function winnerName(m: MatchView): string | null {
  if (m.winner === null) return null;
  const w = m.players[m.winner];
  return isPlayer(w) ? w.name : null;
}
