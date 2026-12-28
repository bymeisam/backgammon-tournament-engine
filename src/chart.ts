import { chartLayout, CHART_SIZES, type ChartBoxSpec, type ChartLayout, type ChartSizes } from "./chartLayout";
import { LUCKY_LOSER_NAME } from "./display";
import type { DoubleEliminationMatch, DoubleEliminationState } from "./doubleElimination.engine";

type MatchSource = { matchId: string; take: "winner" | "loser" };
type Incoming = Map<string, [MatchSource | null, MatchSource | null]>;

export interface TournamentChartBox {
  id: string;
  match: DoubleEliminationMatch;
  number: number;
  labels: [string, string];
  names: [string | null, string | null];
  /** Players who advanced from an opening winners-bracket bye into round two. */
  byePlayers: [boolean, boolean];
  caption?: string;
  moved: boolean;
}

export interface TournamentChartSection {
  title: string;
  layout: ChartLayout;
  boxes: TournamentChartBox[];
}

function matchOrder(state: DoubleEliminationState): DoubleEliminationMatch[] {
  return [
    ...state.matches.filter((m) => m.bracket === "winners").sort((a, b) => a.round - b.round || a.position - b.position),
    ...state.matches.filter((m) => m.bracket === "losers").sort((a, b) => a.round - b.round || a.position - b.position),
    ...state.matches.filter((m) => m.bracket === "final" || m.bracket === "reset"),
  ];
}

function sources(state: DoubleEliminationState): Incoming {
  const result: Incoming = new Map();
  for (const source of state.sources ?? []) {
    const slots = result.get(source.matchId) ?? [null, null];
    slots[source.side] = { matchId: source.sourceMatchId, take: source.take };
    result.set(source.matchId, slots);
  }
  return result;
}

function isHiddenLoserBye(match: DoubleEliminationMatch): boolean {
  return match.bracket === "losers" && match.slots.includes("bye");
}

function visibleSource(state: DoubleEliminationState, incoming: Incoming, matchId: string, side: 0 | 1): MatchSource | null {
  let source = incoming.get(matchId)?.[side] ?? null;
  for (let guard = 0; source && guard <= state.matches.length; guard++) {
    const prior = state.matches.find((match) => match.id === source!.matchId);
    if (!prior || source.take !== "winner" || !isHiddenLoserBye(prior)) return source;
    const passingSide = prior.slots[0] === "bye" ? 1 : 0;
    source = incoming.get(prior.id)?.[passingSide] ?? null;
  }
  return null;
}

function labelFor(state: DoubleEliminationState, playerNames: string[], match: DoubleEliminationMatch, side: 0 | 1, numbers: Map<string, number>, incoming: ReturnType<typeof sources>): string {
  const slot = match.slots[side];
  if (typeof slot === "number") return playerNames[slot];
  if (slot === "bye") return "bye";
  let source = incoming.get(match.id)?.[side];
  if (!source) return "to be decided";
  for (let guard = 0; source && guard <= state.matches.length; guard++) {
    const prior = state.matches.find((item) => item.id === source!.matchId);
    if (!prior) return "to be decided";
    if (source.take === "winner" && prior.status === "bye") {
      const passingSide = prior.slots[0] === "bye" ? 1 : prior.slots[1] === "bye" ? 0 : null;
      const passingPlayer = passingSide === null ? null : prior.slots[passingSide];
      if (typeof passingPlayer === "number") return playerNames[passingPlayer];
      source = passingSide === null ? null : incoming.get(prior.id)?.[passingSide] ?? null;
      continue;
    }
    if (source.take === "winner" && prior.bracket === "losers" && prior.slots.includes("bye")) {
      const passingSide = prior.slots[0] === "bye" ? 1 : 0;
      const passingPlayer = prior.slots[passingSide];
      if (typeof passingPlayer === "number") return playerNames[passingPlayer];
      source = incoming.get(prior.id)?.[passingSide] ?? null;
      continue;
    }
    const people = prior.slots.map((p) => typeof p === "number" ? playerNames[p] : null).filter((p): p is string => p !== null);
    const subject = people.length === 2 ? `${people[0]} vs ${people[1]}` : `match ${numbers.get(source.matchId) ?? "?"}`;
    return `${source.take} of ${subject}`;
  }
  return "to be decided";
}

function section(state: DoubleEliminationState, playerNames: string[], title: string, brackets: DoubleEliminationMatch["bracket"][], sizes: ChartSizes, showOpeningByes = false): TournamentChartSection {
  const final = state.matches.find((match) => match.id === "F");
  const resetNotNeeded = final?.status === "done" && final.winnerSide === 0;
  const ordered = matchOrder(state).filter((m) => brackets.includes(m.bracket) && !(resetNotNeeded && m.id === "R"));
  const sequence = matchOrder(state).filter((match) => match.status !== "bye" && !isHiddenLoserBye(match) && !(resetNotNeeded && match.id === "R"));
  const numbers = new Map(sequence.map((match, index) => [match.id, index + 1]));
  const incoming = sources(state);
  const rounds = [...new Set(ordered.filter((m) => m.bracket === brackets[0]).map((m) => m.round))].sort((a, b) => a - b);
  const highestWinnersRound = brackets[0] === "winners" ? rounds.at(-1) : undefined;
  const unbeatenFinalId = state.playerCount <= 2 || highestWinnersRound === undefined ? undefined : ordered.filter((match) => match.bracket === "winners" && match.round === highestWinnersRound).length === 1
    ? ordered.find((match) => match.bracket === "winners" && match.round === highestWinnersRound)?.id
    : undefined;
  const groups = brackets[0] === "winners"
    ? [...rounds.map((round) => ordered.filter((m) => m.bracket === "winners" && m.round === round)), ...(["final", "reset"] as const).map((bracket) => ordered.filter((m) => m.bracket === bracket))].filter((group) => group.length > 0)
    : rounds.map((round) => ordered.filter((m) => m.round === round));
  const columns = groups.flatMap((roundMatches) => {
    const matchSpecs = roundMatches.map((m): ChartBoxSpec => {
      const openingWinnerBye = m.bracket === "winners" && m.round === 1 && m.status === "bye";
      const hiddenBye = (m.status === "bye" && (!openingWinnerBye || !showOpeningByes)) || (m.bracket === "losers" && m.slots.includes("bye"));
      return {
        id: m.id,
        rows: openingWinnerBye && !showOpeningByes ? 1 : 2,
        hidden: hiddenBye,
        feeders: ([0, 1] as const).flatMap((side) => {
          const source = visibleSource(state, incoming, m.id, side);
          const sourceMatch = source && ordered.find((candidate) => candidate.id === source.matchId);
          const drawableSource = sourceMatch && (brackets[0] === "winners" || sourceMatch.bracket === "losers");
          return drawableSource && source ? [{ from: source.matchId, slot: side }] : [];
        }),
        into: state.sources?.find((source) => source.sourceMatchId === m.id && source.take === "winner")?.matchId ?? m.winnerTo?.matchId ?? null,
      };
    });
    return [matchSpecs];
  }).filter((column) => column.some((box) => !box.hidden));
  const layout = chartLayout(columns, sizes);
  const byId = new Map(ordered.map((match) => [match.id, match]));
  const boxes = columns.flatMap((column) => column.filter((spec) => !spec.hidden).map((spec): TournamentChartBox => {
    const match = byId.get(spec.id);
    if (!match) throw new Error(`Missing match for chart box ${spec.id}`);
    const byePlayers = match.bracket === "winners" && match.round === 2
      ? ([0, 1] as const).map((side) => {
        const source = incoming.get(match.id)?.[side];
        const prior = source && state.matches.find((candidate) => candidate.id === source.matchId);
        return Boolean(source?.take === "winner" && prior?.bracket === "winners" && prior.round === 1 && prior.status === "bye");
      }) as [boolean, boolean]
      : [false, false] as [boolean, boolean];
    return {
      id: match.id,
      match,
      number: numbers.get(match.id) ?? 0,
      labels: [labelFor(state, playerNames, match, 0, numbers, incoming), labelFor(state, playerNames, match, 1, numbers, incoming)] as [string, string],
      names: match.slots.map((slot) => typeof slot === "number" ? playerNames[slot] : null) as [string | null, string | null],
      byePlayers,
      ...(match.id === unbeatenFinalId ? { caption: "Unbeaten final" } : {}),
      moved: Boolean(state.moves?.some((move) => move.matchAId === match.id || move.matchBId === match.id)),
    };
  }));
  return { title, layout, boxes };
}

export function tournamentChart(state: DoubleEliminationState, playerNames: string[], sizes: ChartSizes = CHART_SIZES.phone, showOpeningByes = false): TournamentChartSection[] {
  const winners = section(state, playerNames, "No losses yet, then the final", ["winners", "final", "reset"], sizes, showOpeningByes);
  const losers = section(state, playerNames, "One loss", ["losers"], sizes);
  const engineMatch = state.matches.find((candidate) => candidate.id === "LL")!;
  const match = engineMatch.status === "luckyReady" ? { ...engineMatch, status: "ready" as const } : engineMatch;
  const firstOut = typeof match.slots[0] === "number" ? match.slots[0] : state.luckyLoserFirstOut ?? null;
  const firstOutName = firstOut === null ? null : playerNames[firstOut];
  const box: TournamentChartBox = {
    id: "LL", match, number: 0,
    labels: [firstOutName ?? "1st out", typeof match.slots[1] === "number" ? playerNames[match.slots[1]] : "2nd out"],
    names: [firstOutName, typeof match.slots[1] === "number" ? playerNames[match.slots[1]] : null],
    byePlayers: [false, false], moved: false,
    ...(state.results.find((result) => result.matchId === "LL")?.matchLength ? { caption: `${state.results.find((result) => result.matchId === "LL")!.matchLength}-point match` } : {}),
  };
  return state.luckyLoserEnabled === false
    ? [winners, losers]
    : [winners, losers, { title: LUCKY_LOSER_NAME, layout: chartLayout([[{ id: "LL", rows: 2, hidden: false, feeders: [], into: null }]], sizes), boxes: [box] }];
}
