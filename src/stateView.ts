import type { MatchView, PlayerRef, TournamentDisplayView } from "./types";
import { isOneLossFinal, isOneLossSemi, doubleEliminationMatchActions, doubleEliminationStandings, type DoubleEliminationState } from "./doubleElimination.engine";

/** The tournament settings doubleEliminationDisplayView can't read from the engine state. */
export interface DoubleEliminationDisplayOptions {
  /** Default "Tournament lab". */
  name?: string;
  /** YYYY-MM-DD; default today. */
  playedOn?: string;
  /** Default 7. */
  matchLength?: number | null;
  /** Default 7. */
  losersMatchLength?: number | null;
}

/** Adapt engine state (a stored tournament's or the browser lab's) for the shared, read-only tournament panels. */
export function doubleEliminationDisplayView(state: DoubleEliminationState, names: string[], options: DoubleEliminationDisplayOptions = {}): TournamentDisplayView {
  const players = state.seedOrder.map((index, seed) => ({ index, seed: seed + 1, name: names[index] ?? `Player ${index + 1}` }));
  const byIndex = new Map(players.map((player) => [player.index, player]));
  const ref = (index: number): PlayerRef => ({ index, name: byIndex.get(index)?.name ?? `Player ${index + 1}` });
  const results = new Map(state.results.map((result) => [result.matchId, result]));
  const matches: MatchView[] = state.matches.filter((match) => state.luckyLoserEnabled !== false || match.id !== "LL").map((match) => {
    const result = results.get(match.id);
    const slot = (value: number | null | "bye") => typeof value === "number" ? ref(value) : value;
    return {
      id: match.id,
      bracket: match.bracket,
      round: match.round,
      position: match.position,
      slots: match.slots,
      winner: result?.winnerSide ?? null,
      draw: Boolean(state.oneLossSemiDraw && isOneLossSemi(state, match)),
      scores: result?.scores ?? null,
      walkover: Boolean(result?.walkover),
      enteredBy: result?.enteredBy ?? null,
      enteredAt: result?.enteredAt ?? null,
      changedBy: result?.changedBy ?? null,
      changedAt: result?.changedAt ?? null,
      status: match.status === "luckyReady" ? "ready" : match.status,
      seq: result?.seq ?? null,
      winnerTo: match.winnerTo,
      loserTo: match.loserTo,
      players: [slot(match.slots[0]), slot(match.slots[1])],
    } as unknown as MatchView;
  });
  const standingCounts = new Map<number, { wins: number; matchesPlayed: number }>();
  for (const match of matches) {
    if (match.status !== "done" || match.bracket === "luckyLoser" || match.walkover) continue;
    for (const player of match.players) if (player && player !== "bye") {
      const count = standingCounts.get(player.index) ?? { wins: 0, matchesPlayed: 0 };
      count.matchesPlayed++;
      if (match.winner !== null && match.players[match.winner] === player) count.wins++;
      standingCounts.set(player.index, count);
    }
  }
  const finals = state.matches.find((match) => match.bracket === "winners" && match.winnerTo?.matchId === "F")?.id ?? null;
  const oneLossFinal = state.matches.find(isOneLossFinal);
  const oneLossSemi = oneLossFinal && state.matches.find((match) => isOneLossSemi(state, match));
  const championIndex = doubleEliminationStandings(state).find((standing) => standing.place === 1)?.player ?? null;
  const champion = typeof championIndex === "number" ? ref(championIndex) : null;
  const ll = state.matches.find((match) => match.id === "LL");
  const luckyLoserWinnerIndex = results.get("LL") && ll ? ll.slots[results.get("LL")!.winnerSide] : null;
  return {
    tournament: {
      name: options.name ?? "Tournament lab", playedOn: options.playedOn ?? new Date().toISOString().slice(0, 10), format: "double_elimination",
      status: champion ? "finished" : "running", seeding: "ordered", byePlacement: "standard",
      grandFinalReset: true, luckyLoser: state.luckyLoserEnabled !== false, matchLength: options.matchLength === undefined ? 7 : options.matchLength, losersMatchLength: options.losersMatchLength === undefined ? 7 : options.losersMatchLength, luckyLoserMatchLength: results.get("LL")?.matchLength ?? null,
      scoresRequired: null,
    },
    players, matches, readyMatches: matches.filter((match) => match.status === "ready").map((match) => match.id),
    champion, stageFinals: { winners: finals, losers: oneLossSemi?.id ?? null, bMatch: oneLossFinal?.id ?? null, luckyLoser: state.luckyLoserEnabled !== false ? "LL" : null },
    standings: doubleEliminationStandings(state).map((row) => ({ ...row, wins: standingCounts.get(row.player)?.wins ?? 0, matchesPlayed: standingCounts.get(row.player)?.matchesPlayed ?? 0 })),
    luckyLoserWinner: typeof luckyLoserWinnerIndex === "number" ? ref(luckyLoserWinnerIndex) : null,
    matchActions: doubleEliminationMatchActions(state),
    vanillaChartState: {
      ...state,
      results: state.results.map(({ matchId, players: resultPlayers, winnerSide, seq, matchLength, scores, walkover }) => ({ matchId, players: resultPlayers, winnerSide, seq, ...(matchLength === undefined ? {} : { matchLength }), ...(scores === undefined ? {} : { scores }), ...(walkover ? { walkover } : {}) })),
    },
  };
}
