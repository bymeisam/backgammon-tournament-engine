import { standardSeedOrder } from "./seeding";
/** Standalone, seed-ordered double-elimination bracket used by the tournament pages. */
export type DoubleEliminationSlot = number | null | "bye";
export type DoubleEliminationSide = 0 | 1;
export type DoubleEliminationBracket = "winners" | "losers" | "final" | "reset" | "luckyLoser";

export interface DoubleEliminationMatch {
  id: string;
  bracket: DoubleEliminationBracket;
  round: number;
  position: number;
  slots: [DoubleEliminationSlot, DoubleEliminationSlot];
  winnerSide: DoubleEliminationSide | null;
  status: "waiting" | "ready" | "luckyReady" | "done" | "bye" | "skipped";
  winnerTo: { matchId: string; side: DoubleEliminationSide } | null;
  loserTo: { matchId: string; side: DoubleEliminationSide } | null;
}

export interface DoubleEliminationResult {
  matchId: string;
  players: [number, number];
  winnerSide: DoubleEliminationSide;
  seq: number;
  matchLength?: number;
  scores?: [number, number];
  enteredAt?: string;
  enteredBy?: string;
  changedAt?: string;
  changedBy?: string;
  /**
   * A walkover (rules § 9): the other player didn't play, so `winnerSide`
   * goes through without a game. The bracket treats it as a result; it has no
   * score and doesn't count as a win. Missing on a played result.
   */
  walkover?: true;
}
export interface DoubleEliminationMove { matchAId: string; sideA: DoubleEliminationSide; matchBId: string; sideB: DoubleEliminationSide; seq: number }
export interface DoubleEliminationSource { matchId: string; side: DoubleEliminationSide; sourceMatchId: string; take: "winner" | "loser" }
export interface DoubleEliminationState {
  playerCount: number;
  seedOrder: number[];
  matches: DoubleEliminationMatch[];
  results: DoubleEliminationResult[];
  moves?: DoubleEliminationMove[];
  finalSkipped?: boolean;
  oneLossFinalSkipped?: boolean;
  oneLossSemiSkipped?: boolean;
  luckyLoserEnabled?: boolean;
  luckyLoserSkipped?: boolean;
  oneLossSemiDraw?: boolean;
  /** Individual Not played actions used when ending a tournament early. */
  skippedMatchIds?: string[];
  /** First eligible second-loss elimination, even before LL has its second player. */
  luckyLoserFirstOut?: number | null;
  /**
   * The organiser's lucky-loser pair (#420), two player indexes; null or
   * missing = automatic (the first two players out). Used only while both are
   * out; otherwise the automatic pair applies.
   */
  luckyLoserPick?: [number, number] | null;
  /** The players out (two losses), in the order they went out. Derived during replay. */
  outOrder?: number[];
  /** Effective incoming routes after applying moves. Derived during replay. */
  sources: DoubleEliminationSource[];
}
export interface DoubleEliminationStanding { place: number; player: number }

export function isOneLossFinal(match: DoubleEliminationMatch): boolean {
  return match.bracket === "losers" && match.winnerTo?.matchId === "F" && match.winnerTo.side === 1;
}

/** The lower-bracket match that feeds the One-loss final. */
export function isOneLossSemi(state: DoubleEliminationState, match: DoubleEliminationMatch): boolean {
  const final = state.matches.find(isOneLossFinal);
  return Boolean(final && match.bracket === "losers" && match.winnerTo?.matchId === final.id);
}

export function parseDoubleEliminationResults(value: unknown): DoubleEliminationResult[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => {
    if (!item || typeof item !== "object") return true;
    const result = item as Partial<DoubleEliminationResult>;
    return typeof result.matchId !== "string" || !Array.isArray(result.players) || result.players.length !== 2 ||
      !result.players.every((player) => Number.isInteger(player) && player >= 0) ||
      (result.winnerSide !== 0 && result.winnerSide !== 1) || !Number.isInteger(result.seq) || result.seq! < 1 ||
      (result.matchLength !== undefined && (!Number.isInteger(result.matchLength) || result.matchLength < 1)) ||
      (result.walkover !== undefined && result.walkover !== true) ||
      (result.scores !== undefined && (!Array.isArray(result.scores) || result.scores.length !== 2 || !result.scores.every((score) => Number.isInteger(score) && score >= 0))) ||
      ([result.enteredAt, result.enteredBy, result.changedAt, result.changedBy].some((value) => value !== undefined && typeof value !== "string"));
  })) throw new Error("Stored tournament results are invalid.");
  return value as DoubleEliminationResult[];
}

export function parseDoubleEliminationMoves(value: unknown): DoubleEliminationMove[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.some((item) => !item || typeof item !== "object" ||
    typeof (item as Partial<DoubleEliminationMove>).matchAId !== "string" || typeof (item as Partial<DoubleEliminationMove>).matchBId !== "string" ||
    ((item as Partial<DoubleEliminationMove>).sideA !== 0 && (item as Partial<DoubleEliminationMove>).sideA !== 1) ||
    ((item as Partial<DoubleEliminationMove>).sideB !== 0 && (item as Partial<DoubleEliminationMove>).sideB !== 1) ||
    !Number.isInteger((item as Partial<DoubleEliminationMove>).seq) || (item as Partial<DoubleEliminationMove>).seq! < 1)) throw new Error("Stored tournament lab moves are invalid.");
  return value as DoubleEliminationMove[];
}

const ceilPowerOfTwo = (n: number): number => 2 ** Math.ceil(Math.log2(n));
const winnerId = (round: number, position: number): string => `W${round}-${position}`;
const loserId = (round: number, position: number): string => `L${round}-${position}`;
const emptyMatch = (id: string, bracket: DoubleEliminationBracket, round: number, position: number): DoubleEliminationMatch => ({
  id, bracket, round, position, slots: [null, null], winnerSide: null, status: "waiting", winnerTo: null, loserTo: null,
});

export function buildDoubleElimination(seedOrder: number[]): DoubleEliminationState {
  return recalculate(doubleEliminationSkeleton(seedOrder));
}

/** Restore accepted, stored results against the current seeded roster. */
export function replayDoubleEliminationResults(seedOrder: number[], results: DoubleEliminationResult[]): DoubleEliminationState {
  return recalculate({ ...doubleEliminationSkeleton(seedOrder), results: [...results] });
}

export function replayDoubleElimination(seedOrder: number[], results: DoubleEliminationResult[], moves: DoubleEliminationMove[], finalSkipped = false, oneLossFinalSkipped = false, oneLossSemiSkipped = false, luckyLoserEnabled = true, luckyLoserSkipped = false, luckyLoserPick: [number, number] | null = null): DoubleEliminationState & { moves: DoubleEliminationMove[] } {
  return recalculate({ ...doubleEliminationSkeleton(seedOrder), results: [...results], moves, finalSkipped, oneLossFinalSkipped, oneLossSemiSkipped, luckyLoserEnabled, luckyLoserSkipped, luckyLoserPick } as DoubleEliminationState & { moves: DoubleEliminationMove[] }) as DoubleEliminationState & { moves: DoubleEliminationMove[] };
}

/** Apply a reversible skip to one of the night-ending matches. */
export function recordDoubleEliminationDrop(state: DoubleEliminationState & { moves?: DoubleEliminationMove[] }, matchId: string, draw = false): DoubleEliminationState & { moves?: DoubleEliminationMove[] } {
  const match = state.matches.find((item) => item.id === matchId);
  if (!match) throw new Error("That match cannot be skipped.");
  if (match.status === "done" || match.status === "bye" || match.status === "skipped") throw new Error("That match is already resolved.");
  if (draw && !isOneLossSemi(state, match)) throw new Error("Only the one-loss semi can be a draw.");
  const next = { ...state, finalSkipped: state.finalSkipped, oneLossFinalSkipped: state.oneLossFinalSkipped, oneLossSemiSkipped: state.oneLossSemiSkipped, luckyLoserSkipped: state.luckyLoserSkipped, oneLossSemiDraw: state.oneLossSemiDraw };
  if (matchId === "F") next.finalSkipped = true;
  else if (matchId === "LL") next.luckyLoserSkipped = true;
  else if (isOneLossSemi(state, match)) { next.oneLossSemiSkipped = true; next.oneLossSemiDraw = draw; }
  else if (isOneLossFinal(match)) next.oneLossFinalSkipped = true;
  else {
    next.skippedMatchIds = [...new Set([...(state.skippedMatchIds ?? []), matchId])];
  }
  return recalculate(next as DoubleEliminationState & { moves?: DoubleEliminationMove[] }) as DoubleEliminationState & { moves?: DoubleEliminationMove[] };
}

/** Restore one reversible skip. */
export function restoreDoubleEliminationDrop(state: DoubleEliminationState & { moves?: DoubleEliminationMove[] }, matchId: string): DoubleEliminationState & { moves?: DoubleEliminationMove[] } {
  const next = { ...state, finalSkipped: state.finalSkipped, oneLossFinalSkipped: state.oneLossFinalSkipped, oneLossSemiSkipped: state.oneLossSemiSkipped, luckyLoserSkipped: state.luckyLoserSkipped, oneLossSemiDraw: state.oneLossSemiDraw };
  if (matchId === "F") next.finalSkipped = false;
  else if (matchId === "LL") next.luckyLoserSkipped = false;
  else if (matchId === "B" || state.matches.find((m) => m.id === matchId && isOneLossSemi(state, m))) { next.oneLossSemiSkipped = false; next.oneLossSemiDraw = false; }
  else if (state.matches.find((m) => m.id === matchId && isOneLossFinal(m))) next.oneLossFinalSkipped = false;
  else next.skippedMatchIds = (state.skippedMatchIds ?? []).filter((id) => id !== matchId);
  return recalculate(next as DoubleEliminationState & { moves?: DoubleEliminationMove[] }) as DoubleEliminationState & { moves?: DoubleEliminationMove[] };
}

function doubleEliminationSkeleton(seedOrder: number[]): DoubleEliminationState {
  const n = seedOrder.length;
  if (n < 2 || new Set(seedOrder).size !== n || seedOrder.some((p) => !Number.isInteger(p) || p < 0)) throw new Error("Need at least two uniquely indexed players");
  const size = ceilPowerOfTwo(n);
  const rounds = Math.log2(size);
  const state: DoubleEliminationState = { playerCount: n, seedOrder: [...seedOrder], matches: [], results: [], sources: [] };
  const seedAt = (s: number): DoubleEliminationSlot => s <= n ? seedOrder[s - 1] : "bye";

  for (let r = 1; r <= rounds; r++) {
    const count = size / 2 ** r;
    for (let p = 1; p <= count; p++) {
      const m = emptyMatch(winnerId(r, p), "winners", r, p);
      if (r === 1) {
        const order = standardSeedOrder(size);
        m.slots = [seedAt(order[(p - 1) * 2]), seedAt(order[(p - 1) * 2 + 1])];
      }
      m.winnerTo = r < rounds ? { matchId: winnerId(r + 1, Math.ceil(p / 2)), side: ((p - 1) % 2) as DoubleEliminationSide } : { matchId: "F", side: 0 };
      if (r === 1 && rounds === 1) m.loserTo = { matchId: "F", side: 1 };
      else if (r === 1) m.loserTo = { matchId: loserId(1, Math.ceil(p / 2)), side: ((p - 1) % 2) as DoubleEliminationSide };
      else {
        // Pair each drop with the adjacent lower-bracket match, crossing the pair.
        const lbPosition = count === 1 ? 1 : p % 2 === 1 ? p + 1 : p - 1;
        m.loserTo = { matchId: loserId(2 * (r - 1), lbPosition), side: 1 };
      }
      state.matches.push(m);
    }
    if (r === 1 && rounds > 1) {
      // First losers-only round: adjacent winners round-one losers cross into pairs.
      const lowerCount = size / 4;
      for (let p = 1; p <= lowerCount; p++) {
        const l = emptyMatch(loserId(1, p), "losers", 1, p);
        l.winnerTo = { matchId: loserId(2, p), side: 0 };
        state.matches.push(l);
      }
    }
    if (r > 1) {
      const dropRound = 2 * (r - 1);
      const dropCount = size / 2 ** r;
      for (let p = 1; p <= dropCount; p++) {
        const lower = emptyMatch(loserId(dropRound, p), "losers", dropRound, p);
        lower.winnerTo = dropRound === 2 * (rounds - 1) ? { matchId: "F", side: 1 } : { matchId: loserId(dropRound + 1, Math.ceil(p / 2)), side: ((p - 1) % 2) as DoubleEliminationSide };
        state.matches.push(lower);
        if (dropRound + 1 <= 2 * (rounds - 1)) {
          const nextCount = size / 2 ** (Math.ceil((dropRound + 1) / 2) + 1);
          if (p <= nextCount && !state.matches.some((x) => x.id === loserId(dropRound + 1, p))) {
            const thinning = emptyMatch(loserId(dropRound + 1, p), "losers", dropRound + 1, p);
            thinning.winnerTo = (dropRound + 1 === 2 * (rounds - 1)) ? { matchId: "F", side: 1 } : { matchId: loserId(dropRound + 2, p), side: 0 };
            state.matches.push(thinning);
          }
        }
      }
    }
  }
  // Route first-round losers into the first lower round; second-round losers cross to avoid an early rematch.
  for (const m of state.matches.filter((x) => x.bracket === "winners" && x.round === 1 && rounds > 1)) {
    const pos = Math.ceil(m.position / 2);
    m.loserTo = { matchId: loserId(1, pos), side: ((m.position - 1) % 2) as DoubleEliminationSide };
  }
  const final = emptyMatch("F", "final", 1, 1);
  final.winnerTo = { matchId: "R", side: 0 };
  final.loserTo = { matchId: "R", side: 1 };
  state.matches.push(final, emptyMatch("R", "reset", 1, 1));
  state.matches.push(emptyMatch("LL", "luckyLoser", 1, 1));
  return state;
}

function recalculate(input: DoubleEliminationState & { moves?: DoubleEliminationMove[] }): DoubleEliminationState & { moves?: DoubleEliminationMove[] } {
  const matches: DoubleEliminationMatch[] = doubleEliminationSkeleton(input.seedOrder).matches;
  const byId = new Map(matches.map((m) => [m.id, m]));
  const destinations = new Map<string, { matchId: string; side: DoubleEliminationSide; take: "winner" | "loser" }>();
  for (const match of matches) {
    if (match.winnerTo) destinations.set(`${match.id}:winner`, { ...match.winnerTo, take: "winner" });
    if (match.loserTo) destinations.set(`${match.id}:loser`, { ...match.loserTo, take: "loser" });
  }
  const incomingSources = (): DoubleEliminationSource[] => [...destinations.entries()].map(([key, target]) => {
    const [sourceMatchId, take] = key.split(":");
    return { matchId: target.matchId, side: target.side, sourceMatchId, take: take as "winner" | "loser" };
  });
  // Winners moves swap the two draw slots behind the seats (#427). They edit
  // the draw itself, so apply them before progress() can resolve any bye. A
  // move applies when neither visible box had a result before it.
  const winnersMoves = (input.moves ?? []).filter((move) => byId.get(move.matchAId)?.bracket === "winners" && byId.get(move.matchBId)?.bracket === "winners").sort((a, b) => a.seq - b.seq);
  const acceptedWinnersMoves: DoubleEliminationMove[] = [];
  for (const move of winnersMoves) {
    const resultedBefore = (matchId: string): boolean => input.results.some((result) => result.seq < move.seq && result.matchId === matchId);
    const entries = moveEntries(matches, incomingSources(), resultedBefore, move.matchAId, move.sideA, move.matchBId, move.sideB);
    if (!entries || entries[0].kind !== "draw" || entries[1].kind !== "draw") continue;
    const [a, b] = entries;
    const drawA = byId.get(a.matchId)!; const drawB = byId.get(b.matchId)!;
    [drawA.slots[a.side], drawB.slots[b.side]] = [drawB.slots[b.side], drawA.slots[a.side]];
    acceptedWinnersMoves.push(move);
  }
  const accepted: DoubleEliminationResult[] = [];
  const luckyLoser = byId.get("LL")!;
  const outOrder: number[] = [];
  const losses = new Map<number, number>();
  const events = [...input.results.map((value) => ({ type: "result" as const, value })), ...(input.moves ?? []).filter((move) => !winnersMoves.includes(move)).map((value) => ({ type: "move" as const, value }))].sort((a, b) => a.value.seq - b.value.seq);
  const route = (match: DoubleEliminationMatch): void => {
    const winner = match.winnerSide;
    if (winner === null) return;
    const winnerPlayer = match.slots[winner];
    const loserPlayer = match.slots[1 - winner];
    const winnerTo = destinations.get(`${match.id}:winner`);
    const loserTo = destinations.get(`${match.id}:loser`);
    if (winnerTo && (typeof winnerPlayer === "number" || winnerPlayer === "bye")) byId.get(winnerTo.matchId)!.slots[winnerTo.side] = winnerPlayer;
    if (loserTo && (typeof loserPlayer === "number" || loserPlayer === "bye")) byId.get(loserTo.matchId)!.slots[loserTo.side] = loserPlayer;
  };
  const progress = (): void => {
    let changed = true;
    while (changed) {
      changed = false;
      for (const m of matches) {
        if (m.status !== "waiting") continue;
        if (m.slots[0] === "bye" && m.slots[1] === "bye") {
          m.winnerSide = 0; m.status = "bye"; route(m); changed = true;
        } else if (m.slots.includes("bye")) {
          const side = m.slots[0] === "bye" ? 1 : 0;
          const player = m.slots[side];
          if (typeof player === "number") {
            m.winnerSide = side as DoubleEliminationSide; m.status = "bye"; route(m); changed = true;
          }
        } else if (typeof m.slots[0] === "number" && typeof m.slots[1] === "number") m.status = "ready";
      }
    }
  };
  /** The player a drop-down arrow carries now: its winners match's loser, or nobody while it is unplayed. */
  const carried = (sourceMatchId: string): DoubleEliminationSlot => {
    const source = byId.get(sourceMatchId)!;
    return source.status === "done" && source.winnerSide !== null ? source.slots[1 - source.winnerSide] : null;
  };
  /** Put a player (or nobody) in a seat and pass them on through any losers bye boxes. */
  const placeAlong = (start: { matchId: string; side: DoubleEliminationSide }, player: DoubleEliminationSlot): void => {
    let seat: { matchId: string; side: DoubleEliminationSide } | undefined = start;
    for (let guard = 0; seat && guard <= matches.length; guard++) {
      const box = byId.get(seat.matchId)!;
      box.slots[seat.side] = player;
      if (box.slots[1 - seat.side] !== "bye") {
        box.winnerSide = null;
        box.status = box.slots.every((slot) => typeof slot === "number") ? "ready" : "waiting";
        return;
      }
      box.winnerSide = typeof player === "number" ? seat.side : null;
      box.status = typeof player === "number" ? "bye" : "waiting";
      seat = destinations.get(`${box.id}:winner`);
    }
  };
  const acceptedMoves: DoubleEliminationMove[] = [...acceptedWinnersMoves];
  for (const event of events) {
    progress();
    if (event.type === "move") {
      // Losers moves swap the destinations of the two drop-down arrows behind
      // the seats (#427), and nothing else: a take "winner" arrow never changes.
      const move = event.value;
      const entries = moveEntries(matches, incomingSources(), (matchId) => byId.get(matchId)?.status === "done", move.matchAId, move.sideA, move.matchBId, move.sideB);
      if (!entries || entries[0].kind !== "drop" || entries[1].kind !== "drop") continue;
      const keyA = `${entries[0].sourceMatchId}:loser`; const keyB = `${entries[1].sourceMatchId}:loser`;
      const destA = destinations.get(keyA)!; const destB = destinations.get(keyB)!;
      destinations.set(keyA, destB);
      destinations.set(keyB, destA);
      placeAlong(destB, carried(entries[0].sourceMatchId));
      placeAlong(destA, carried(entries[1].sourceMatchId));
      progress();
      acceptedMoves.push(move); continue;
    }
    const result = event.value;
    if (result.matchId === "LL") {
      const pair = luckyLoserPair(outOrder, input.luckyLoserEnabled !== false, input.luckyLoserPick);
      if (!pair || luckyLoser.status !== "luckyReady" && luckyLoser.status !== "done" || pair[0] !== result.players[0] || pair[1] !== result.players[1] || !result.walkover && (!Number.isInteger(result.matchLength) || (result.matchLength ?? 0) < 1)) continue;
      luckyLoser.winnerSide = result.winnerSide; luckyLoser.status = "done"; accepted.push(result); continue;
    }
    const m = byId.get(result.matchId);
    if (!m || m.status !== "ready" || typeof m.slots[0] !== "number" || typeof m.slots[1] !== "number") continue;
    if (m.slots[0] !== result.players[0] || m.slots[1] !== result.players[1]) continue;
    m.winnerSide = result.winnerSide; m.status = "done"; accepted.push(result); route(m);
    if (m.bracket !== "final" && m.bracket !== "reset") {
      const loser = m.slots[1 - result.winnerSide];
      if (typeof loser === "number") {
        const count = (losses.get(loser) ?? 0) + 1;
        losses.set(loser, count);
        if (count === 2 && !outOrder.includes(loser)) outOrder.push(loser);
      }
    }
    // Refilled while LL is unplayed: a picked pair (#420) applies once both
    // picked players are out, which can be after the automatic pair filled.
    const pair = luckyLoserPair(outOrder, input.luckyLoserEnabled !== false, input.luckyLoserPick);
    if (pair && (luckyLoser.status === "waiting" || luckyLoser.status === "luckyReady")) { luckyLoser.slots = pair; luckyLoser.status = "luckyReady"; }
  }
  progress();
  const finalResult = accepted.find((result) => result.matchId === "F");
  const reset = byId.get("R")!;
  if (!finalResult || finalResult.winnerSide === 0) {
    reset.slots = [null, null]; reset.winnerSide = null; reset.status = "waiting";
  }
  const final = byId.get("F")!;
  const oneLossFinal = matches.find(isOneLossFinal);
  const oneLossSemi = oneLossFinal && matches.find((match) => match.bracket === "losers" && match.winnerTo?.matchId === oneLossFinal.id);
  const finalSkipped = Boolean(input.finalSkipped && final.status !== "done");
  const oneLossFinalSkipped = Boolean(input.oneLossFinalSkipped && oneLossFinal && oneLossFinal.status !== "done");
  const oneLossSemiSkipped = Boolean(input.oneLossSemiSkipped && oneLossSemi && oneLossSemi.status !== "done");
  if (oneLossSemiSkipped && oneLossSemi) {
    oneLossSemi.status = "skipped";
    oneLossFinal!.status = "skipped";
    final.status = "skipped";
    reset.status = "skipped";
  } else if (oneLossFinalSkipped && oneLossFinal) {
    oneLossFinal.status = "skipped";
    final.status = "skipped";
    reset.status = "skipped";
  } else if (finalSkipped) {
    final.status = "skipped";
    reset.status = "skipped";
  }
  const luckyLoserSkipped = Boolean(input.luckyLoserSkipped && luckyLoser.status !== "done");
  if (luckyLoserSkipped) luckyLoser.status = "skipped";
  for (const skippedId of input.skippedMatchIds ?? []) {
    const match = byId.get(skippedId);
    if (match && match.status !== "done" && match.status !== "bye") match.status = "skipped";
  }
  return { ...input, finalSkipped, oneLossFinalSkipped, oneLossSemiSkipped, luckyLoserEnabled: input.luckyLoserEnabled !== false, luckyLoserSkipped, luckyLoserFirstOut: outOrder[0] ?? null, outOrder: [...outOrder], matches, results: accepted, sources: incomingSources(), ...(input.moves ? { moves: acceptedMoves } : {}) };
}

/**
 * The LL pair: the organiser's pick (#420) when both picked players are out,
 * ordered by when they went out; otherwise the first two players out.
 */
function luckyLoserPair(outOrder: number[], enabled: boolean, pick?: [number, number] | null): [number, number] | null {
  if (!enabled) return null;
  if (pick && pick[0] !== pick[1] && outOrder.includes(pick[0]) && outOrder.includes(pick[1])) {
    return outOrder.indexOf(pick[0]) < outOrder.indexOf(pick[1]) ? [pick[0], pick[1]] : [pick[1], pick[0]];
  }
  return outOrder.length >= 2 ? [outOrder[0], outOrder[1]] : null;
}

/**
 * Where a newcomer spot's player comes from (#427): a draw slot in winners, or
 * a drop-down arrow (a winners match's loser) in losers. A move swaps these.
 */
export type DoubleEliminationEntryArrow = { kind: "draw"; matchId: string; side: DoubleEliminationSide } | { kind: "drop"; sourceMatchId: string };

const hasByeSlot = (match: DoubleEliminationMatch): boolean => match.slots.includes("bye");

/**
 * The entry arrow of a seat: follow its feeding source back through any bye
 * boxes (a box with a "bye" slot passes its other side on) to the draw (W1) or
 * to a drop-down arrow. A seat fed by a real match's winner in the same
 * bracket, a seat holding a bye, or a bye's own drop-down has none.
 */
export function doubleEliminationEntryArrow(matches: DoubleEliminationMatch[], sources: DoubleEliminationSource[], matchId: string, side: DoubleEliminationSide): DoubleEliminationEntryArrow | null {
  const byId = new Map(matches.map((match) => [match.id, match]));
  let match = byId.get(matchId);
  let seatSide = side;
  for (let guard = 0; match && guard <= matches.length; guard++) {
    if (match.slots[seatSide] === "bye") return null;
    if (match.bracket === "winners" && match.round === 1) return { kind: "draw", matchId: match.id, side: seatSide };
    const here: DoubleEliminationMatch = match; const hereSide = seatSide;
    const source = sources.find((item) => item.matchId === here.id && item.side === hereSide);
    const prior = source && byId.get(source.sourceMatchId);
    if (!source || !prior) return null;
    if (source.take === "loser") return here.bracket === "losers" && prior.bracket === "winners" && !hasByeSlot(prior) ? { kind: "drop", sourceMatchId: prior.id } : null;
    if (prior.bracket !== here.bracket || !hasByeSlot(prior) || (prior.slots[0] === "bye" && prior.slots[1] === "bye")) return null;
    match = prior;
    seatSide = prior.slots[0] === "bye" ? 1 : 0;
  }
  return null;
}

/** A newcomer spot is a seat with an entry arrow (#427; a bye is only a tag). */
export function isDoubleEliminationNewcomerSpot(state: DoubleEliminationState, matchId: string, side: DoubleEliminationSide): boolean {
  return doubleEliminationEntryArrow(state.matches, state.sources ?? [], matchId, side) !== null;
}

const sameEntry = (a: DoubleEliminationEntryArrow, b: DoubleEliminationEntryArrow): boolean =>
  a.kind === "draw" && b.kind === "draw" ? a.matchId === b.matchId && a.side === b.side : a.kind === "drop" && b.kind === "drop" && a.sourceMatchId === b.sourceMatchId;

/**
 * The visible seat a seat stands for: a seat in a hidden bye box passes its
 * player on, so follow its winner arrow forward until a box with no bye. The
 * chart's Edit draw names a bye-advanced player by their round-one bye seat;
 * this maps it to the round-two seat they hold. Null for a bye seat itself.
 */
export function doubleEliminationVisibleSeat(matches: DoubleEliminationMatch[], sources: DoubleEliminationSource[], matchId: string, side: DoubleEliminationSide): { matchId: string; side: DoubleEliminationSide } | null {
  const byId = new Map(matches.map((match) => [match.id, match]));
  let seat: { matchId: string; side: DoubleEliminationSide } = { matchId, side };
  for (let guard = 0; guard <= matches.length; guard++) {
    const box = byId.get(seat.matchId);
    if (!box || box.slots[seat.side] === "bye") return null;
    if (!hasByeSlot(box)) return seat;
    const next = sources.find((source) => source.sourceMatchId === box.id && source.take === "winner");
    if (!next) return null;
    seat = { matchId: next.matchId, side: next.side };
  }
  return null;
}

/**
 * The one check a move between two seats must pass to apply, on record and on
 * replay alike: both seats are newcomer spots in different boxes of the same
 * bracket (winners or losers) with different entry arrows, and neither visible box has a result.
 * A seat in a hidden bye box counts as the visible seat it feeds, so a result
 * there blocks it. Returns the two entry arrows, or null when the move doesn't
 * apply. It skips the holding-a-player check on purpose, so a
 * move survives undoing the result that fed it.
 */
function moveEntries(matches: DoubleEliminationMatch[], sources: DoubleEliminationSource[], hasResult: (matchId: string) => boolean, matchAId: string, sideA: DoubleEliminationSide, matchBId: string, sideB: DoubleEliminationSide): [DoubleEliminationEntryArrow, DoubleEliminationEntryArrow] | null {
  const seatA = doubleEliminationVisibleSeat(matches, sources, matchAId, sideA);
  const seatB = doubleEliminationVisibleSeat(matches, sources, matchBId, sideB);
  const a = seatA && matches.find((match) => match.id === seatA.matchId);
  const b = seatB && matches.find((match) => match.id === seatB.matchId);
  // Two seats of one box are refused, as before #427: swapping them only flips the box's sides.
  if (!seatA || !seatB || !a || !b || a.id === b.id || a.bracket !== b.bracket || (a.bracket !== "winners" && a.bracket !== "losers")) return null;
  if (hasResult(a.id) || hasResult(b.id)) return null;
  const entryA = doubleEliminationEntryArrow(matches, sources, a.id, seatA.side);
  const entryB = doubleEliminationEntryArrow(matches, sources, b.id, seatB.side);
  if (!entryA || !entryB || sameEntry(entryA, entryB)) return null;
  return [entryA, entryB];
}

/** Whether a move between these two seats applies to this state (the same check replay uses). */
export function doubleEliminationMoveAllowed(state: DoubleEliminationState, matchAId: string, sideA: DoubleEliminationSide, matchBId: string, sideB: DoubleEliminationSide): boolean {
  return moveEntries(state.matches, state.sources ?? [], (matchId) => state.results.some((result) => result.matchId === matchId), matchAId, sideA, matchBId, sideB) !== null;
}

export function recordDoubleEliminationMove(state: DoubleEliminationState & { moves?: DoubleEliminationMove[] }, matchAId: string, sideA: DoubleEliminationSide, matchBId: string, sideB: DoubleEliminationSide): DoubleEliminationState & { moves: DoubleEliminationMove[] } {
  const a = state.matches.find((m) => m.id === matchAId); const b = state.matches.find((m) => m.id === matchBId);
  if (!a || !b || !doubleEliminationMoveAllowed(state, matchAId, sideA, matchBId, sideB)) throw new Error("Those bracket slots cannot be moved.");
  const seq = Math.max(0, ...state.results.map((x) => x.seq), ...(state.moves ?? []).map((x) => x.seq)) + 1;
  return recalculate({ ...state, moves: [...(state.moves ?? []), { matchAId, sideA, matchBId, sideB, seq }] }) as DoubleEliminationState & { moves: DoubleEliminationMove[] };
}

/** Apply several player swaps in sequence; callers persist this list as one write. */
export function recordDoubleEliminationMoves(state: DoubleEliminationState & { moves?: DoubleEliminationMove[] }, inputs: Omit<DoubleEliminationMove, "seq">[]): DoubleEliminationState & { moves: DoubleEliminationMove[] } {
  if (!inputs.length) throw new Error("Choose at least one player swap.");
  let next = state;
  for (const input of inputs) next = recordDoubleEliminationMove(next, input.matchAId, input.sideA, input.matchBId, input.sideB);
  return next as DoubleEliminationState & { moves: DoubleEliminationMove[] };
}

export function recordDoubleEliminationResult(
  state: DoubleEliminationState,
  matchId: string,
  winnerSide: DoubleEliminationSide,
  scores?: [number, number],
  audit?: { at: string; by: string },
): DoubleEliminationState {
  const match = state.matches.find((m) => m.id === matchId);
  if (!match || (match.status !== "ready" && match.status !== "done")) throw new Error(`Match ${matchId} is not playable`);
  const previous = state.results.find((result) => result.matchId === matchId);
  const seq = previous?.seq ?? Math.max(0, ...state.results.map((x) => x.seq), ...(state.moves ?? []).map((x) => x.seq)) + 1;
  const players = match.slots as [number, number];
  const changed = Boolean(previous && (previous.winnerSide !== winnerSide || previous.walkover || JSON.stringify(previous.scores ?? null) !== JSON.stringify(scores ?? null)));
  const result: DoubleEliminationResult = {
    ...withoutWalkover(previous),
    matchId,
    players,
    winnerSide,
    seq,
    ...(scores ? { scores } : {}),
    ...(!scores ? { scores: undefined } : {}),
    ...(audit && !previous ? { enteredAt: audit.at, enteredBy: audit.by } : {}),
    ...(audit && changed ? { changedAt: audit.at, changedBy: audit.by } : {}),
  };
  return recalculate({ ...state, results: [...state.results.filter((item) => item.matchId !== matchId), result] });
}

export function recordDoubleEliminationLuckyLoserResult(
  state: DoubleEliminationState,
  winnerSide: DoubleEliminationSide,
  matchLength: number,
  scores?: [number, number],
  audit?: { at: string; by: string },
): DoubleEliminationState {
  const match = state.matches.find((m) => m.id === "LL");
  if (!match || match.status !== "luckyReady" && match.status !== "done") throw new Error("Lucky loser match is not playable");
  if (!Number.isInteger(matchLength) || matchLength < 1) throw new Error("Lucky loser match length must be a whole number of points");
  const previous = state.results.find((result) => result.matchId === "LL");
  const seq = previous?.seq ?? Math.max(0, ...state.results.map((x) => x.seq), ...(state.moves ?? []).map((x) => x.seq)) + 1;
  const changed = Boolean(previous && (previous.winnerSide !== winnerSide || previous.walkover || previous.matchLength !== matchLength || JSON.stringify(previous.scores ?? null) !== JSON.stringify(scores ?? null)));
  const result: DoubleEliminationResult = {
    ...withoutWalkover(previous),
    matchId: "LL",
    players: match.slots as [number, number],
    winnerSide,
    seq,
    matchLength,
    ...(scores ? { scores } : {}),
    ...(!scores ? { scores: undefined } : {}),
    ...(audit && !previous ? { enteredAt: audit.at, enteredBy: audit.by } : {}),
    ...(audit && changed ? { changedAt: audit.at, changedBy: audit.by } : {}),
  };
  return recalculate({ ...state, results: [...state.results.filter((item) => item.matchId !== "LL"), result] });
}

/** A stored result without its walkover mark (a played result replacing a walkover). */
function withoutWalkover(result: DoubleEliminationResult | undefined): Partial<DoubleEliminationResult> {
  if (!result) return {};
  const { walkover: _walkover, ...rest } = result;
  return rest;
}

/**
 * Record a walkover (rules § 9): the player in `goesThrough` goes through and
 * the other follows the loser's path, exactly as for a played result, but with
 * no score and marked `walkover`. Works on any playable match, the
 * lucky-loser match included (no match length needed). Undo it like any
 * result (clearDoubleEliminationResult); a played result entered later replaces it.
 */
export function recordDoubleEliminationWalkover(
  state: DoubleEliminationState,
  matchId: string,
  goesThrough: DoubleEliminationSide,
  audit?: { at: string; by: string },
): DoubleEliminationState {
  const match = state.matches.find((m) => m.id === matchId);
  const playable = match && (match.status === "ready" || match.status === "done" || (match.id === "LL" && match.status === "luckyReady"));
  if (!match || !playable || typeof match.slots[0] !== "number" || typeof match.slots[1] !== "number") throw new Error(`Match ${matchId} is not playable`);
  const previous = state.results.find((result) => result.matchId === matchId);
  const seq = previous?.seq ?? Math.max(0, ...state.results.map((x) => x.seq), ...(state.moves ?? []).map((x) => x.seq)) + 1;
  const changed = Boolean(previous && (previous.winnerSide !== goesThrough || !previous.walkover));
  const { scores: _scores, matchLength: _matchLength, ...kept } = previous ?? ({} as Partial<DoubleEliminationResult>);
  const result: DoubleEliminationResult = {
    ...kept,
    matchId,
    players: match.slots as [number, number],
    winnerSide: goesThrough,
    seq,
    walkover: true,
    ...(audit && !previous ? { enteredAt: audit.at, enteredBy: audit.by } : {}),
    ...(audit && changed ? { changedAt: audit.at, changedBy: audit.by } : {}),
  };
  return recalculate({ ...state, results: [...state.results.filter((item) => item.matchId !== matchId), result] });
}

export function clearDoubleEliminationResult(state: DoubleEliminationState, matchId: string): DoubleEliminationState {
  const result = state.results.find((r) => r.matchId === matchId);
  if (!result) return state;
  return recalculate({ ...state, results: state.results.filter((r) => r.matchId !== matchId) });
}

export type DoubleEliminationUndoCheck = { ok: true } | { ok: false; blockedBy: string[] };

/**
 * What can be done to one match (tournament rules § 8, #430), worked out once
 * by the engine and carried by the view as plain data:
 * - "open": no result yet; enter the winner (or Not played / draw where that
 *   match allows it).
 * - "undo": it has a result (a winner, a draw or Not played) and neither of
 *   its players has a result in a later match; undo (or restore) only.
 * - "locked": a later match holds a result for one of its players. Nothing
 *   until those are undone; blockedBy lists them, the player's next one first.
 */
export type MatchAction = { kind: "open" } | { kind: "undo" } | { kind: "locked"; blockedBy: string[] };

/**
 * The matches skipped by their own action (a drawn semi, or End closing it),
 * not as a consequence of another skip. The labels use it too (#431): these
 * read "Draw", the cascade ones "Not needed".
 */
export function doubleEliminationExplicitSkips(state: DoubleEliminationState): Set<string> {
  const ids = new Set(state.skippedMatchIds ?? []);
  if (state.finalSkipped) ids.add("F");
  if (state.luckyLoserSkipped) ids.add("LL");
  const semi = state.matches.find((match) => isOneLossSemi(state, match));
  if (state.oneLossSemiSkipped && semi) ids.add(semi.id);
  const oneLossFinal = state.matches.find(isOneLossFinal);
  if (state.oneLossFinalSkipped && oneLossFinal) ids.add(oneLossFinal.id);
  return ids;
}

/**
 * Every match's action (§ 8). A "result" is a winner marked, a draw, or Not
 * played. "Later", for a winner marked, is a higher seq (a player's results
 * are entered in bracket order). A skipped match never has a seq the lab can
 * know, so it uses the seq-free form: any skipped match other than this one
 * with one of its players in its slots counts as later, cascade-skipped ones
 * included (a player goes no further than a skipped match, so it is always
 * that player's last). A match skipped only because another was (a cascade)
 * has no action of its own: it is locked behind the explicit skips.
 * A drawn or Not played match's seq is its drop's seq when the state carries
 * drops (the store's does, the lab's doesn't); unknown, no winner marked
 * counts as after it, since its players go no further.
 */
export function doubleEliminationMatchActions(state: DoubleEliminationState & { drops?: { matchId: string; seq: number; draw: boolean }[] }): Record<string, MatchAction> {
  const explicit = doubleEliminationExplicitSkips(state);
  const skipped = state.matches.filter((match) => match.status === "skipped");
  const actions: Record<string, MatchAction> = {};
  for (const match of state.matches) {
    const result = state.results.find((item) => item.matchId === match.id);
    let players: number[];
    let seq: number;
    if (result) {
      players = [...result.players];
      seq = result.seq;
    } else if (match.status === "skipped") {
      if (!explicit.has(match.id)) {
        actions[match.id] = { kind: "locked", blockedBy: [...explicit].filter((id) => id !== match.id) };
        continue;
      }
      players = match.slots.filter((slot): slot is number => typeof slot === "number");
      seq = state.drops?.find((drop) => drop.matchId === match.id)?.seq ?? Number.POSITIVE_INFINITY;
    } else {
      actions[match.id] = { kind: "open" };
      continue;
    }
    const blockedBy = [
      ...state.results
        .filter((other) => other.matchId !== match.id && other.seq > seq && other.players.some((player) => players.includes(player)))
        .sort((a, b) => a.seq - b.seq)
        .map((other) => other.matchId),
      ...skipped
        .filter((other) => other.id !== match.id && other.slots.some((slot) => typeof slot === "number" && players.includes(slot)))
        .map((other) => other.id),
    ];
    actions[match.id] = blockedBy.length ? { kind: "locked", blockedBy } : { kind: "undo" };
  }
  return actions;
}

/**
 * Whether a result (or a draw, or a Not played match) can be undone: the
 * "undo" action of doubleEliminationMatchActions. A match with nothing to undo is
 * { ok: false, blockedBy: [] }.
 */
export function canUndoDoubleEliminationResult(state: DoubleEliminationState & { drops?: { matchId: string; seq: number; draw: boolean }[] }, matchId: string): DoubleEliminationUndoCheck {
  const action = doubleEliminationMatchActions(state)[matchId];
  if (action?.kind === "undo") return { ok: true };
  return { ok: false, blockedBy: action?.kind === "locked" ? action.blockedBy : [] };
}

export function doubleEliminationStandings(state: DoubleEliminationState): DoubleEliminationStanding[] {
  const losses = new Map<number, number>();
  const eliminated = new Map<number, number>();
  for (const result of state.results) {
    const match = state.matches.find((m) => m.id === result.matchId)!;
    if (match.bracket === "luckyLoser") continue;
    const loser = match.slots[1 - result.winnerSide];
    if (typeof loser === "number") {
      const count = (losses.get(loser) ?? 0) + 1;
      losses.set(loser, count);
      if (count === 2 && match.bracket === "losers") eliminated.set(loser, match.round);
    }
  }
  const final = state.matches.find((m) => m.id === "F")!;
  const reset = state.matches.find((m) => m.id === "R")!;
  if (state.oneLossSemiSkipped) {
    const unbeatenFinal = state.matches.find((match) => match.bracket === "winners" && match.winnerTo?.matchId === "F" && match.winnerTo.side === 0);
    const semi = state.matches.find((match) => isOneLossSemi(state, match));
    const unbeatenResult = unbeatenFinal && state.results.find((result) => result.matchId === unbeatenFinal.id);
    const champion = unbeatenResult ? unbeatenFinal!.slots[unbeatenResult.winnerSide] : null;
    const runnerUp = unbeatenResult ? unbeatenFinal!.slots[1 - unbeatenResult.winnerSide] : null;
    const thirds = semi?.slots.filter((player): player is number => typeof player === "number") ?? [];
    const placed = [champion, runnerUp, ...thirds].filter((player): player is number => typeof player === "number");
    return [
      ...(typeof champion === "number" ? [{ place: 1, player: champion }] : []),
      ...(typeof runnerUp === "number" ? [{ place: 2, player: runnerUp }] : []),
      ...thirds.map((player) => ({ place: 3, player })),
      ...eliminatedStandings(state, eliminated, placed, 5),
    ];
  }
  if (state.oneLossFinalSkipped) {
    const unbeatenFinal = state.matches.find((match) => match.bracket === "winners" && match.winnerTo?.matchId === "F" && match.winnerTo.side === 0);
    const oneLossFinal = state.matches.find(isOneLossFinal);
    const unbeatenResult = unbeatenFinal && state.results.find((result) => result.matchId === unbeatenFinal.id);
    const champion = unbeatenResult ? unbeatenFinal!.slots[unbeatenResult.winnerSide] : null;
    const runnerUp = unbeatenResult ? unbeatenFinal!.slots[1 - unbeatenResult.winnerSide] : null;
    const third = typeof runnerUp === "number" ? oneLossFinal?.slots.find((player) => typeof player === "number" && player !== runnerUp) : null;
    const placed = [champion, runnerUp, third].filter((player): player is number => typeof player === "number");
    return [
      ...(typeof champion === "number" ? [{ place: 1, player: champion }] : []),
      ...(typeof runnerUp === "number" ? [{ place: 2, player: runnerUp }] : []),
      ...(typeof third === "number" ? [{ place: 3, player: third }] : []),
      ...eliminatedStandings(state, eliminated, placed, 4),
    ];
  }
  if (final.status === "skipped") {
    const champion = final.slots[0];
    const runnerUp = final.slots[1];
    const placed = [champion, runnerUp].filter((player): player is number => typeof player === "number");
    return [
      ...(typeof champion === "number" ? [{ place: 1, player: champion }] : []),
      ...(typeof runnerUp === "number" ? [{ place: 2, player: runnerUp }] : []),
      ...eliminatedStandings(state, eliminated, placed),
    ];
  }
  if (reset.status === "done" && reset.winnerSide !== null) {
    const winner = reset.slots[reset.winnerSide] as number;
    const runnerUp = reset.slots[1 - reset.winnerSide] as number;
    return [{ place: 1, player: winner }, { place: 2, player: runnerUp }, ...eliminatedStandings(state, eliminated, [winner, runnerUp])];
  }
  if (final.status === "done" && final.winnerSide !== null) {
    if (final.winnerSide === 1) return eliminatedStandings(state, eliminated, []);
    const champion = final.slots[final.winnerSide] as number;
    const runnerUp = final.slots[1 - final.winnerSide] as number;
    return [{ place: 1, player: champion }, { place: 2, player: runnerUp }, ...eliminatedStandings(state, eliminated, [champion, runnerUp])];
  }
  return eliminatedStandings(state, eliminated, []);
}

function eliminatedStandings(state: DoubleEliminationState, eliminated: Map<number, number>, alreadyPlaced: number[], firstPlace?: number): DoubleEliminationStanding[] {
  const out = new Set(alreadyPlaced);
  const entries = [...eliminated].filter(([p]) => !out.has(p)).sort((a, b) => firstPlace === undefined ? a[1] - b[1] : b[1] - a[1]);
  const groups: [number, number[]][] = [];
  for (const [player, round] of entries) {
    const group = groups.find(([key]) => key === round);
    if (group) group[1].push(player);
    else groups.push([round, [player]]);
  }
  const standings: DoubleEliminationStanding[] = [];
  // In a partial tournament, the first players eliminated are at the bottom
  // of the current field. Count up from there instead of assigning them 3rd.
  let place = firstPlace ?? 0;
  for (const [, players] of groups) {
    if (firstPlace === undefined) {
      const round = eliminated.get(players[0])!;
      const playableMatchesThroughRound = state.matches.filter((match) =>
        match.bracket === "losers" && match.round <= round && match.status !== "bye" && match.status !== "skipped" && !match.slots.includes("bye"),
      ).length;
      place = state.playerCount - playableMatchesThroughRound + 1;
    }
    for (const player of players) standings.push({ place, player });
    if (firstPlace !== undefined) place += players.length;
  }
  return standings.sort((a, b) => a.place - b.place);
}
