import { standardSeedOrder } from "./seeding";

/**
 * Single elimination (rules § 10): a knockout. Lose once and you're out; the
 * last player left wins. Its own engine: it shares nothing with double
 * elimination but the seeding helper, and a tournament is saved and replayed
 * on its own.
 *
 * The state is plain JSON: the players in seed order plus results and moves
 * in seq order. replaySingleElimination rebuilds everything from them; every
 * record function goes through it.
 *
 * Byes are a tag (§ 6): there are no bye matches. A player with a bye starts
 * in their round-two seat, and that seat is marked `bye`.
 *
 * Match ids are "R<round>-<position>" in the full power-of-two bracket; a
 * round-one pair with a bye has no match, so some round-one ids are missing.
 * The final is the one match in the last round.
 */

export type SingleEliminationSide = 0 | 1;

export interface SingleEliminationMatch {
  id: string;
  round: number;
  position: number;
  /** The player in each seat, or null while it waits for a match's winner. */
  slots: [number | null, number | null];
  /** Seats whose player starts here by a bye (round two only). */
  bye: [boolean, boolean];
  status: "waiting" | "ready" | "done";
  winnerSide: SingleEliminationSide | null;
  /** Where the winner goes; null for the final. */
  winnerTo: { matchId: string; side: SingleEliminationSide } | null;
}

export interface SingleEliminationResult {
  matchId: string;
  players: [number, number];
  winnerSide: SingleEliminationSide;
  seq: number;
  scores?: [number, number];
  /** A walkover (rules § 9): no game, no score, not a win. Missing on a played result. */
  walkover?: true;
  enteredAt?: string;
  enteredBy?: string;
}

/** A swap of the players in two draw seats (rules § 10). */
export interface SingleEliminationMove { matchAId: string; sideA: SingleEliminationSide; matchBId: string; sideB: SingleEliminationSide; seq: number }

export interface SingleEliminationSeat { matchId: string; side: SingleEliminationSide }

export interface SingleEliminationState {
  playerCount: number;
  seedOrder: number[];
  /** Rounds in the bracket; the last is the final. */
  rounds: number;
  matches: SingleEliminationMatch[];
  /** Accepted results, in seq order. */
  results: SingleEliminationResult[];
  /** Accepted moves, in seq order. */
  moves: SingleEliminationMove[];
}

export interface SingleEliminationStanding { place: number; player: number }

/** What a match allows (rules § 8): enter a result, undo it, or nothing until later results are undone. */
export type SingleEliminationMatchAction = { kind: "open" } | { kind: "undo" } | { kind: "locked"; blockedBy: string[] };

const matchId = (round: number, position: number): string => `R${round}-${position}`;
const seatKey = (seat: SingleEliminationSeat): string => `${seat.matchId}:${seat.side}`;
const nextSeq = (state: Pick<SingleEliminationState, "results" | "moves">): number =>
  Math.max(0, ...state.results.map((result) => result.seq), ...state.moves.map((move) => move.seq)) + 1;

/** The empty bracket and where each player starts (the draw seats). */
function skeleton(seedOrder: number[]): { rounds: number; matches: SingleEliminationMatch[]; draw: Map<string, number>; byeSeats: Set<string> } {
  const n = seedOrder.length;
  if (n < 2 || new Set(seedOrder).size !== n || seedOrder.some((player) => !Number.isInteger(player) || player < 0)) throw new Error("Need at least two uniquely indexed players");
  let size = 2;
  while (size < n) size *= 2;
  const rounds = Math.log2(size);
  const seeds = standardSeedOrder(size);
  const matches: SingleEliminationMatch[] = [];
  const draw = new Map<string, number>();
  const byeSeats = new Set<string>();
  for (let round = 1; round <= rounds; round++) {
    for (let position = 1; position <= size / 2 ** round; position++) {
      const winnerTo = round === rounds ? null : { matchId: matchId(round + 1, Math.ceil(position / 2)), side: ((position - 1) % 2) as SingleEliminationSide };
      if (round === 1) {
        const [a, b] = [seeds[2 * (position - 1)], seeds[2 * position - 1]];
        if (a > n || b > n) {
          // A bye: the real seed starts in its round-two seat (at most one seed of a pair is missing).
          const seat = { matchId: winnerTo!.matchId, side: winnerTo!.side };
          draw.set(seatKey(seat), seedOrder[Math.min(a, b) - 1]);
          byeSeats.add(seatKey(seat));
          continue;
        }
        draw.set(seatKey({ matchId: matchId(1, position), side: 0 }), seedOrder[a - 1]);
        draw.set(seatKey({ matchId: matchId(1, position), side: 1 }), seedOrder[b - 1]);
      }
      matches.push({ id: matchId(round, position), round, position, slots: [null, null], bye: [false, false], status: "waiting", winnerSide: null, winnerTo });
    }
  }
  return { rounds, matches, draw, byeSeats };
}

/** Lay out the draw, then apply results in order. Returns the results it accepted. */
function layout(matches: SingleEliminationMatch[], draw: Map<string, number>, byeSeats: Set<string>, results: SingleEliminationResult[]): { matches: SingleEliminationMatch[]; accepted: SingleEliminationResult[] } {
  const fresh = matches.map((match) => ({ ...match, slots: [null, null] as [number | null, number | null], bye: [false, false] as [boolean, boolean], status: "waiting" as SingleEliminationMatch["status"], winnerSide: null as SingleEliminationSide | null }));
  const byId = new Map(fresh.map((match) => [match.id, match]));
  for (const match of fresh) for (const side of [0, 1] as const) {
    const key = seatKey({ matchId: match.id, side });
    const player = draw.get(key);
    if (player !== undefined) match.slots[side] = player;
    match.bye[side] = byeSeats.has(key);
  }
  const refresh = (match: SingleEliminationMatch): void => {
    if (match.status !== "done") match.status = match.slots.every((slot) => slot !== null) ? "ready" : "waiting";
  };
  fresh.forEach(refresh);
  const accepted: SingleEliminationResult[] = [];
  for (const result of [...results].sort((a, b) => a.seq - b.seq)) {
    const match = byId.get(result.matchId);
    if (!match || match.status !== "ready" || match.slots[0] !== result.players[0] || match.slots[1] !== result.players[1]) continue;
    match.status = "done";
    match.winnerSide = result.winnerSide;
    accepted.push(result);
    if (match.winnerTo) {
      const next = byId.get(match.winnerTo.matchId)!;
      next.slots[match.winnerTo.side] = match.slots[result.winnerSide];
      refresh(next);
    }
  }
  return { matches: fresh, accepted };
}

/** The draw seats (round one, and round two by a bye) that hold a player in a match with no result. */
function openDrawSeats(state: SingleEliminationState, byeSeats: Set<string>): SingleEliminationSeat[] {
  return state.matches.filter((match) => match.status !== "done").flatMap((match) =>
    ([0, 1] as const).filter((side) => match.slots[side] !== null && (match.round === 1 || byeSeats.has(seatKey({ matchId: match.id, side })))).map((side) => ({ matchId: match.id, side })));
}

function moveAllowed(state: SingleEliminationState, byeSeats: Set<string>, a: SingleEliminationSeat, b: SingleEliminationSeat): boolean {
  if (a.matchId === b.matchId) return false; // a swap inside one match only flips its sides
  const open = openDrawSeats(state, byeSeats).map(seatKey);
  return open.includes(seatKey(a)) && open.includes(seatKey(b));
}

/** Rebuild a tournament from its players, results and moves (seq order). Events the rules refuse are left out. */
export function replaySingleElimination(seedOrder: number[], results: SingleEliminationResult[] = [], moves: SingleEliminationMove[] = []): SingleEliminationState {
  const { rounds, matches, draw, byeSeats } = skeleton(seedOrder);
  const events = [...results.map((value) => ({ kind: "result" as const, value })), ...moves.map((value) => ({ kind: "move" as const, value }))].sort((a, b) => a.value.seq - b.value.seq);
  const keptResults: SingleEliminationResult[] = [];
  const keptMoves: SingleEliminationMove[] = [];
  let state: SingleEliminationState = { playerCount: seedOrder.length, seedOrder: [...seedOrder], rounds, matches: layout(matches, draw, byeSeats, []).matches, results: [], moves: [] };
  for (const event of events) {
    if (event.kind === "move") {
      const move = event.value;
      const a = { matchId: move.matchAId, side: move.sideA }; const b = { matchId: move.matchBId, side: move.sideB };
      if (!moveAllowed(state, byeSeats, a, b)) continue;
      const playerA = draw.get(seatKey(a))!; const playerB = draw.get(seatKey(b))!;
      draw.set(seatKey(a), playerB); draw.set(seatKey(b), playerA);
      keptMoves.push(move);
    } else {
      keptResults.push(event.value);
    }
    const { matches: laidOut, accepted } = layout(matches, draw, byeSeats, keptResults);
    keptResults.splice(0, keptResults.length, ...accepted);
    state = { ...state, matches: laidOut, results: [...accepted], moves: [...keptMoves] };
  }
  return state;
}

export function buildSingleElimination(seedOrder: number[]): SingleEliminationState {
  return replaySingleElimination(seedOrder);
}

const replayWith = (state: SingleEliminationState, results: SingleEliminationResult[], moves: SingleEliminationMove[]): SingleEliminationState =>
  replaySingleElimination(state.seedOrder, results, moves);

function readyMatch(state: SingleEliminationState, id: string): SingleEliminationMatch {
  const match = state.matches.find((item) => item.id === id);
  if (!match || match.status !== "ready") throw new Error(match?.status === "done" ? `Match ${id} already has a result. Undo it first.` : `Match ${id} is not playable`);
  return match;
}

/** Enter a played result. Only on a match ready to play: fixing a result is undo, then enter it again (§ 8). */
export function recordSingleEliminationResult(state: SingleEliminationState, id: string, winnerSide: SingleEliminationSide, scores?: [number, number], audit?: { at: string; by: string }): SingleEliminationState {
  const match = readyMatch(state, id);
  const result: SingleEliminationResult = { matchId: id, players: match.slots as [number, number], winnerSide, seq: nextSeq(state), ...(scores ? { scores } : {}), ...(audit ? { enteredAt: audit.at, enteredBy: audit.by } : {}) };
  return replayWith(state, [...state.results, result], state.moves);
}

/** A walkover (rules § 9): `goesThrough` goes through, no score, marked `walkover`. */
export function recordSingleEliminationWalkover(state: SingleEliminationState, id: string, goesThrough: SingleEliminationSide, audit?: { at: string; by: string }): SingleEliminationState {
  const match = readyMatch(state, id);
  const result: SingleEliminationResult = { matchId: id, players: match.slots as [number, number], winnerSide: goesThrough, seq: nextSeq(state), walkover: true, ...(audit ? { enteredAt: audit.at, enteredBy: audit.by } : {}) };
  return replayWith(state, [...state.results, result], state.moves);
}

/** What each match allows (§ 8). Locked: a player of this match has a result in a later match; blockedBy lists those, the next one first. */
export function singleEliminationMatchActions(state: SingleEliminationState): Record<string, SingleEliminationMatchAction> {
  const actions: Record<string, SingleEliminationMatchAction> = {};
  for (const match of state.matches) {
    const result = state.results.find((item) => item.matchId === match.id);
    if (!result) { actions[match.id] = { kind: "open" }; continue; }
    const later = state.results.filter((item) => item.seq > result.seq && item.players.some((player) => result.players.includes(player))).sort((a, b) => a.seq - b.seq);
    actions[match.id] = later.length ? { kind: "locked", blockedBy: later.map((item) => item.matchId) } : { kind: "undo" };
  }
  return actions;
}

/** Undo a result. Refused while it's locked (§ 8): nothing is ever cleared by itself. */
export function clearSingleEliminationResult(state: SingleEliminationState, id: string): SingleEliminationState {
  const action = singleEliminationMatchActions(state)[id];
  if (!action || action.kind === "open") throw new Error(`Match ${id} has no result to undo.`);
  if (action.kind === "locked") throw new Error(`Undo ${action.blockedBy[0]} first.`);
  return replayWith(state, state.results.filter((result) => result.matchId !== id), state.moves);
}

const byeSeatsOf = (state: SingleEliminationState): Set<string> =>
  new Set(state.matches.flatMap((match) => ([0, 1] as const).filter((side) => match.bye[side]).map((side) => seatKey({ matchId: match.id, side }))));

/** The seats a director can pick for a swap: a player with no result yet, in a match with no result (round one, or round two by a bye). */
export function singleEliminationMovableSpots(state: SingleEliminationState): SingleEliminationSeat[] {
  return openDrawSeats(state, byeSeatsOf(state));
}

/** Where the player in `from` can be swapped to: every other movable seat outside its own match. Empty when `from` can't be picked. */
export function singleEliminationMoveTargets(state: SingleEliminationState, from: SingleEliminationSeat): SingleEliminationSeat[] {
  const spots = singleEliminationMovableSpots(state);
  if (!spots.some((spot) => seatKey(spot) === seatKey(from))) return [];
  return spots.filter((spot) => spot.matchId !== from.matchId);
}

export function singleEliminationMoveAllowed(state: SingleEliminationState, a: SingleEliminationSeat, b: SingleEliminationSeat): boolean {
  return moveAllowed(state, byeSeatsOf(state), a, b);
}

/** Swap the players in two draw seats (rules § 10). A bye stays with its seat: whoever moves in has the bye. */
export function recordSingleEliminationMove(state: SingleEliminationState, a: SingleEliminationSeat, b: SingleEliminationSeat): SingleEliminationState {
  if (!singleEliminationMoveAllowed(state, a, b)) throw new Error("Those players can't be swapped.");
  return replayWith(state, state.results, [...state.moves, { matchAId: a.matchId, sideA: a.side, matchBId: b.matchId, sideB: b.side, seq: nextSeq(state) }]);
}

/**
 * Places (§ 10): 1st the winner, 2nd the final's loser, joint 3rd the
 * semi-final losers, joint 5th the quarter-final losers, and so on. A player
 * is listed as soon as they're out; best place first.
 */
export function singleEliminationStandings(state: SingleEliminationState): SingleEliminationStanding[] {
  const standings: SingleEliminationStanding[] = [];
  for (const match of state.matches) {
    if (match.status !== "done" || match.winnerSide === null) continue;
    standings.push({ place: 2 ** (state.rounds - match.round) + 1, player: match.slots[1 - match.winnerSide]! });
    if (match.round === state.rounds) standings.push({ place: 1, player: match.slots[match.winnerSide]! });
  }
  return standings.sort((a, b) => a.place - b.place || state.seedOrder.indexOf(a.player) - state.seedOrder.indexOf(b.player));
}

/** The winner once the final has a result, else null. */
export function singleEliminationChampion(state: SingleEliminationState): number | null {
  return singleEliminationStandings(state).find((standing) => standing.place === 1)?.player ?? null;
}

const isSide = (value: unknown): value is SingleEliminationSide => value === 0 || value === 1;
const isPlayer = (value: unknown): boolean => Number.isInteger(value) && (value as number) >= 0;

/** Check stored results (JSON) before replaying them. */
export function parseSingleEliminationResults(value: unknown): SingleEliminationResult[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => {
    if (!item || typeof item !== "object") return true;
    const result = item as Partial<SingleEliminationResult>;
    return typeof result.matchId !== "string" || !Array.isArray(result.players) || result.players.length !== 2 || !result.players.every(isPlayer) ||
      !isSide(result.winnerSide) || !Number.isInteger(result.seq) || result.seq! < 1 ||
      (result.walkover !== undefined && result.walkover !== true) ||
      (result.scores !== undefined && (!Array.isArray(result.scores) || result.scores.length !== 2 || !result.scores.every(isPlayer))) ||
      [result.enteredAt, result.enteredBy].some((text) => text !== undefined && typeof text !== "string");
  })) throw new Error("Stored tournament results are invalid.");
  return value as SingleEliminationResult[];
}

/** Check stored moves (JSON) before replaying them. */
export function parseSingleEliminationMoves(value: unknown): SingleEliminationMove[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => {
    if (!item || typeof item !== "object") return true;
    const move = item as Partial<SingleEliminationMove>;
    return typeof move.matchAId !== "string" || typeof move.matchBId !== "string" || !isSide(move.sideA) || !isSide(move.sideB) || !Number.isInteger(move.seq) || move.seq! < 1;
  })) throw new Error("Stored tournament moves are invalid.");
  return value as SingleEliminationMove[];
}
