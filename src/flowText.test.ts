import { describe, expect, it } from "vitest";
import { buildDoubleElimination, isOneLossSemi, recordDoubleEliminationDrop, recordDoubleEliminationLuckyLoserResult, recordDoubleEliminationResult, type DoubleEliminationState } from "./doubleElimination.engine";
import {
  byLossesEmptyText,
  byLossesSections,
  buildTournamentReport,
  defaultFlowTab,
  flowRowLines,
  NOTHING_HERE,
  parseFlowTab,
  resultTime,
  splitLeadName,
  whatsOnEmptyText,
  winnerName,
  drawStart,
  knockoutOrder,
  luckyLoserFlowMatch,
  outRows,
  playerNext,
  matchActionVerb,
  resultNotice,
  resultRows,
  resultText,
  playedMatchSuffix,
  placeTagKind,
  rowBadge,
  slotWording,
  specialMatchName,
  matchName,
  resultSheetHeading,
  resultSheetMeta,
  chartMatchNumbers,
  whatsOnSections,
  type FlowRow,
  type FlowSlot,
} from "./flowText";
import { testDisplayView } from "./testView";
import type { TournamentDisplayView } from "./types";

// By seed (ordered seeding: player index = seed - 1).
const FIVE = ["Reza", "Kaveh", "Mina", "Ali", "Sara"];
const TWELVE = ["Reza", "Kaveh", "Mina", "Omid", "Ali", "Parisa", "Leila", "Babak", "Nazanin", "Sara", "Dara", "Hoda"];

function badgeText(row: FlowRow, section: Parameters<typeof rowBadge>[1]): string | null {
  return rowBadge(row, section)?.text ?? null;
}

function viewOf(state: DoubleEliminationState, names: string[]): TournamentDisplayView {
  return testDisplayView(state, names, (i) => `P${i + 1}`);
}

const build = (o: { playerCount: number; luckyLoser?: boolean; grandFinalReset?: boolean }): DoubleEliminationState => {
  const state = buildDoubleElimination(Array.from({ length: o.playerCount }, (_, i) => i));
  return { ...state, luckyLoserEnabled: o.luckyLoser === true };
};
const readyMatches = (state: DoubleEliminationState) => state.matches.filter((m) => m.status === "ready" || m.status === "luckyReady");
const win = (s: DoubleEliminationState, id: string, side: 0 | 1 = 0): DoubleEliminationState =>
  id === "LL" ? recordDoubleEliminationLuckyLoserResult(s, side, 7, side === 0 ? [7, 3] : [3, 7]) : recordDoubleEliminationResult(s, id, side, side === 0 ? [7, 3] : [3, 7]);
const recordDraw = (s: DoubleEliminationState, id: string): DoubleEliminationState => recordDoubleEliminationDrop(s, id, true);
const match = (v: TournamentDisplayView, id: string) => v.matches.find((m) => m.id === id)!;
const slotText = (s: FlowSlot): string => (s.kind === "player" ? `${s.player.name}${s.bye ? " (bye)" : ""}` : `[${s.text}]`);
const rowText = (r: FlowRow): string => `${r.slots.map(slotText).join(" vs ")}`;
const keys = (rows: FlowRow[]): string[] => rows.map((r) => r.key);

describe("5 players (fixed one-loss side, lucky loser and deciding match on)", () => {
  const start = build({ playerCount: 5, luckyLoser: true, grandFinalReset: true });

  it("puts round 1 as [1,bye] [4,5] [2,bye] [3,bye], so seeds 2 and 3 meet in round 2", () => {
    const v = viewOf(start, FIVE);
    const entries = drawStart(v);
    expect(entries.map((e) => (e.kind === "bye" ? `${e.player.name} · Bye` : rowTextOf(e.match)))).toEqual(["Reza · Bye", "Ali vs Sara", "Kaveh · Bye", "Mina · Bye"]);
    const reza = entries[0];
    expect(reza.kind === "bye" && reza.sentence).toBe("Reza has a bye and plays the winner of Ali vs Sara");
    expect(reza.kind === "bye" && reza.meets).toEqual({ kind: "match", matchId: "W1-2" });
    const kaveh = entries[2];
    expect(kaveh.kind === "bye" && kaveh.meets).toEqual({ kind: "bye", player: { index: 2, name: "Mina" } });
    expect(kaveh.kind === "bye" && kaveh.sentence).toBe("Kaveh has a bye and plays Mina");
  });

  it("at the start: Reza's single bye waits with a Bye badge; the two bye players play now with no Bye", () => {
    const v = viewOf(start, FIVE);
    const w = whatsOnSections(v);
    expect(keys(w.playingNow)).toEqual(["W1-2", "W2-2"]);
    expect(w.playingNow.map((r) => badgeText(r, "playingNow"))).toEqual(["No losses", "No losses"]);
    expect(w.waiting.map(rowText)).toEqual(["Reza (bye) vs [winner of Ali vs Sara]"]);
    expect(badgeText(w.waiting[0], "waiting")).toBe("Bye");
    expect(playerNext(v, 0)).toEqual({ kind: "waiting", text: "Reza has a bye and plays the winner of Ali vs Sara." });
    expect(playerNext(v, 1)).toEqual({ kind: "playing", text: "Kaveh plays Mina now." });

    const b = byLossesSections(v);
    expect(keys(b.noLosses)).toEqual(["W1-2", "W2-1", "W2-2"]);
    expect(b.noLosses.map((r) => badgeText(r, "noLosses"))).toEqual(["Playing", "Bye", "Playing"]);
    expect(b.oneLoss).toEqual([]);
    expect(b.luckyLoser.map(rowText)).toEqual(["[the first player knocked out] vs [the next player knocked out]"]);
    expect(badgeText(b.luckyLoser[0], "luckyLoser")).toBe("Waiting");
  });

  it("follows hidden one-loss bye matches back to the real feeder", () => {
    const v = viewOf(start, FIVE);
    // L2-1 side 0 is fed by a hidden L1 match (bye vs the loser of Ali vs Sara).
    expect(slotWording(v, match(v, "L2-1"), 0)).toEqual({ kind: "pending", text: "loser of Ali vs Sara", phrase: "the loser of Ali vs Sara" });
    // Cut off at one level: one player known, then the match name.
    expect(slotWording(v, match(v, "W3-1"), 0)).toMatchObject({ text: "winner of match 2" });
    expect(slotWording(v, match(v, "F"), 1)).toMatchObject({ text: "winner of the one-loss final" });
  });

  it("names the special matches", () => {
    const v = viewOf(start, FIVE);
    expect(["W2-1", "W3-1", "L3-1", "L4-1", "F", "R"].map((id) => specialMatchName(match(v, id), v))).toEqual([null, "Unbeaten final", null, "One-loss final", "Final", "Deciding match"]);
    expect(specialMatchName({ id: "LL", bracket: "luckyLoser", round: 1 }, v)).toBe("Lucky loser");
    expect(matchName(v, match(v, "W1-2"))).toBe("Ali vs Sara");
    expect(matchName(v, match(v, "W2-1"))).toBe(`match ${chartMatchNumbers(v).get("W2-1")}`);
    expect(matchName(v, match(v, "L4-1"))).toBe("the one-loss final");
    expect(matchName(v, match(v, "F"))).toBe("the final");
  });

  it("titles the result sheet with the matchup and keeps numbered and special match details below", () => {
    const v = viewOf(start, FIVE);
    const ordinary = match(v, "W1-2");
    expect(resultSheetHeading(v, ordinary)).toBe("Ali vs Sara");
    expect(resultSheetMeta(v, ordinary, 7)).toBe(`Match ${chartMatchNumbers(v).get(ordinary.id)} · 7-point match`);

    const final = match(v, "F");
    expect(resultSheetHeading(v, final)).toBe("Final");
    expect(resultSheetMeta(v, final, 7)).toBe(`Match ${chartMatchNumbers(v).get(final.id)} · 7-point match`);

    const namedFinal = { ...final, players: [{ index: 0, name: "Ana" }, { index: 1, name: "Ben" }] as typeof final.players };
    expect(resultSheetHeading(v, namedFinal)).toBe("Ana vs Ben");
    expect(resultSheetMeta(v, namedFinal, 7)).toBe(`Match ${chartMatchNumbers(v).get(final.id)} · Final · 7-point match`);

    const semi = match(v, "L3-1");
    const namedSemi = { ...semi, players: [{ index: 0, name: "Ana" }, { index: 1, name: "Ben" }] as typeof semi.players };
    expect(resultSheetMeta(v, namedSemi, 7)).toBe(`Match ${chartMatchNumbers(v).get(semi.id)} · One-loss semi · 7-point match`);
    expect(resultSheetHeading(v, semi)).toBe("One-loss semi");
    expect(resultSheetMeta(v, match(v, "W2-1"), 7)).toBe("7-point match");
  });

  it("returns semantic kinds with live and special match tags", () => {
    const v = viewOf(start, FIVE);
    const w = whatsOnSections(v);
    expect(rowBadge(w.playingNow[0], "playingNow")).toEqual({ text: "No losses", kind: "noLosses" });
    expect(rowBadge(byLossesSections(v).noLosses[0], "noLosses")).toEqual({ text: "Playing", kind: "playing" });
    expect(rowBadge(w.waiting[0], "waiting")).toEqual({ text: "Bye", kind: "bye" });
    expect(rowBadge(byLossesSections(v).luckyLoser[0], "luckyLoser")).toEqual({ text: "Waiting", kind: "waiting" });

    const afterFirst = viewOf(win(start, "W1-2"), FIVE);
    expect(rowBadge(whatsOnSections(afterFirst).waiting[0], "waiting")).toEqual({ text: "1 loss", kind: "oneLoss" });
    const taggedSpecial = new Map<string, string | undefined>();
    let state = start;
    for (const id of ["W1-2", "W2-1", "W2-2", "L2-1", "L3-1", "W3-1", "L4-1", "F", "R"]) {
      state = win(state, id, id === "F" || id === "R" ? 1 : 0);
      taggedSpecial.set(id, resultRows(viewOf(state, FIVE)).find((row) => row.match.id === id)?.badge?.kind);
    }
    const specials = [taggedSpecial.get("W3-1"), taggedSpecial.get("L4-1"), taggedSpecial.get("F"), taggedSpecial.get("R")];
    expect(specials).toEqual(["unbeatenFinal", "oneLossFinal", "final", "decidingMatch"]);
  });

  it("classifies each place label, including joint first and joint fifth", () => {
    expect([
      placeTagKind(1, false), placeTagKind(1, true), placeTagKind(2, false), placeTagKind(3, false),
      placeTagKind(5, false), placeTagKind(5, true),
    ]).toEqual(["firstPlace", "jointFirstPlace", "secondPlace", "thirdPlace", "otherPlace", "jointOtherPlace"]);
  });

  it("mid-night: one-loss waiting rows carry no Bye, the first knockout fills the lucky-loser slot", () => {
    let s = win(start, "W1-2"); // Ali beats Sara
    let v = viewOf(s, FIVE);
    const w = whatsOnSections(v);
    expect(w.waiting.map(rowText)).toEqual(["Sara vs [loser of Kaveh vs Mina]"]);
    expect(badgeText(w.waiting[0], "waiting")).toBe("1 loss");
    expect(playerNext(v, 4).text).toBe("Sara is waiting, plays the loser of Kaveh vs Mina.");
    expect(byLossesSections(v).oneLoss.map((r) => badgeText(r, "oneLoss"))).toEqual(["Waiting"]);

    s = win(win(s, "W2-1"), "W2-2"); // Reza beats Ali, Kaveh beats Mina
    v = viewOf(s, FIVE);
    expect(whatsOnSections(v).playingNow.map((r) => [r.key, badgeText(r, "playingNow")])).toEqual([["L2-1", "1 loss"], ["W3-1", "Unbeaten final"]]);

    s = win(s, "L2-1"); // Sara knocks Mina out
    v = viewOf(s, FIVE);
    expect(byLossesEmptyText("luckyLoser", v)).toBe("Mina plays the next player knocked out.");
    expect(outRows(v)).toEqual([{ player: { index: 2, name: "Mina" }, text: "Mina lost to Sara 3–7", badge: "Lucky loser", placeLabel: "5th" }]);
    expect(byLossesSections(v).outCount).toBe(1);
    expect(buildTournamentReport(v).find((player) => player.player.name === "Mina")).toMatchObject({ out: true, tag: { text: "5th", kind: "otherPlace" } });
    expect(luckyLoserFlowMatch(v)?.players).toEqual([{ index: 2, name: "Mina" }, null]);
    const lucky = whatsOnSections(v).waiting.find((r) => r.group === "luckyLoser")!;
    expect(rowText(lucky)).toBe("Mina vs [the next player knocked out]");
    expect(badgeText(lucky, "waiting")).toBe("Lucky loser");
    expect(playerNext(v, 2)).toEqual({ kind: "outLuckyLoser", text: "Mina is out and plays the next player knocked out for Lucky loser." });
  });

  it("someone out, the finals, the deciding match and the finish", () => {
    let s = ["W1-2", "W2-1", "W2-2", "L2-1", "L3-1", "W3-1"].reduce((acc, id) => win(acc, id), start);
    let v = viewOf(s, FIVE);
    // Ali out second: the lucky-loser match is real and playing.
    expect(knockoutOrder(v).map((k) => k.player.name)).toEqual(["Mina", "Ali"]);
    const lucky = whatsOnSections(v).playingNow.find((r) => r.key === "LL")!;
    expect(badgeText(lucky, "playingNow")).toBe("Lucky loser");
    expect(badgeText(byLossesSections(v).luckyLoser[0], "luckyLoser")).toBe("Playing");
    expect(playerNext(v, 3)).toEqual({ kind: "outLuckyLoser", text: "Ali is out and plays Mina now for Lucky loser." });
    const waitingFinal = byLossesSections(v).noLosses.at(-1)!;
    expect([waitingFinal.key, rowText(waitingFinal), badgeText(waitingFinal, "noLosses")]).toEqual(["F", "Reza vs [winner of the one-loss final]", "Final"]);
    expect(resultRows(v).map((r) => [r.text, r.badge?.text])[0]).toEqual(["Reza beat Kaveh 7–3", "Unbeaten final"]);
    expect(resultRows(v).find((row) => row.match.id === "L2-1")?.outPlayers).toEqual([{ text: "Mina out", kind: "outPlayer" }]);

    s = win(s, "L4-1");
    v = viewOf(s, FIVE);

    s = win(s, "F", 1); // Sara wins the final: the deciding match is on
    v = viewOf(s, FIVE);
    const noLosses = byLossesSections(v).noLosses;
    expect(noLosses.map((r) => [r.key, badgeText(r, "noLosses")])).toEqual([["R", "Deciding match"]]);
    expect(whatsOnSections(v).playingNow.map((r) => [r.key, badgeText(r, "playingNow")])).toEqual([["R", "Deciding match"], ["LL", "Lucky loser"]]);

    s = win(win(s, "R", 1), "LL");
    v = viewOf(s, FIVE);
    expect(playerNext(v, 0)).toEqual({ kind: "won", text: "Reza won the tournament." });
    expect(playerNext(v, 4)).toEqual({ kind: "out", text: "Sara is out." });
    expect(whatsOnSections(v)).toMatchObject({ playingNow: [], waiting: [] });
    expect(byLossesSections(v)).toMatchObject({ noLosses: [], oneLoss: [], luckyLoser: [] });
    expect(outRows(v).map((o) => [o.text, o.badge])).toEqual([
      ["Mina lost to Sara 3–7", "Lucky loser"],
      ["Ali lost to Sara 3–7", "Lucky loser"],
      ["Kaveh lost to Sara 3–7", null],
      ["Sara lost to Reza 3–7", null],
    ]);
    expect(resultRows(v).slice(0, 3).map((r) => [r.text, r.badge?.text])).toEqual([
      ["Mina beat Ali 7–3", "Lucky loser"],
      ["Reza beat Sara 7–3", "Deciding match"],
      ["Sara beat Reza 7–3", "Final"],
    ]);
    const knockedOutResult = resultRows(v).find((row) => row.match.id === "R")!;
    expect(knockedOutResult.badge?.text).toBe("Deciding match");
    expect(knockedOutResult.badge?.kind).toBe("decidingMatch");
    expect(knockedOutResult.outPlayers).toEqual([{ text: "Sara out", kind: "outPlayer" }]);
    expect(resultRows(v).find((row) => row.match.id === "LL")?.badge?.kind).toBe("luckyLoser");
  });
});

function rowTextOf(m: TournamentDisplayView["matches"][number]): string {
  return m.players.map((p) => (p && p !== "bye" ? p.name : "?")).join(" vs ");
}

describe("12 players (four byes)", () => {
  const start = build({ playerCount: 12 });

  it("puts round 1 as [1,0] [8,9] [4,0] [5,12] [2,0] [7,10] [3,0] [6,11]", () => {
    const v = viewOf(start, TWELVE);
    const seed = (p: unknown): number => (p && p !== "bye" ? v.players[(p as { index: number }).index].seed : 0);
    const round1 = v.matches.filter((m) => m.bracket === "winners" && m.round === 1).map((m) => m.players.map(seed));
    expect(round1).toEqual([[1, 0], [8, 9], [4, 0], [5, 12], [2, 0], [7, 10], [3, 0], [6, 11]]);
    expect(drawStart(v).map((e) => (e.kind === "bye" ? `${e.player.name} · Bye` : rowTextOf(e.match)))).toEqual([
      "Reza · Bye", "Babak vs Nazanin", "Omid · Bye", "Ali vs Hoda", "Kaveh · Bye", "Leila vs Sara", "Mina · Bye", "Parisa vs Dara",
    ]);
  });

  it("at the start: four Bye rows waiting, four first matches playing", () => {
    const v = viewOf(start, TWELVE);
    const w = whatsOnSections(v);
    expect(w.playingNow.map(rowText)).toEqual(["Babak vs Nazanin", "Ali vs Hoda", "Leila vs Sara", "Parisa vs Dara"]);
    expect(w.waiting.map((r) => [rowText(r), badgeText(r, "waiting")])).toEqual([
      ["Reza (bye) vs [winner of Babak vs Nazanin]", "Bye"],
      ["Omid (bye) vs [winner of Ali vs Hoda]", "Bye"],
      ["Kaveh (bye) vs [winner of Leila vs Sara]", "Bye"],
      ["Mina (bye) vs [winner of Parisa vs Dara]", "Bye"],
    ]);
  });

  it("a first-match loser waits on the one-loss side with no Bye; the bye player's row loses Bye once the opponent is known", () => {
    const s = win(win(start, "W1-2"), "W1-8"); // Babak beats Nazanin, Parisa beats Dara
    const v = viewOf(s, TWELVE);
    const w = whatsOnSections(v);
    const nazanin = w.waiting.find((r) => r.slots[0].kind === "player" && r.slots[0].player.name === "Nazanin")!;
    expect(rowText(nazanin)).toBe("Nazanin vs [loser of match 6]");
    expect(badgeText(nazanin, "waiting")).toBe("1 loss");
    expect(playerNext(v, 8).text).toBe("Nazanin is waiting, plays the loser of match 6.");
    const minaRow = w.playingNow.find((r) => r.key === "W2-4")!;
    expect([rowText(minaRow), badgeText(minaRow, "playingNow")]).toEqual(["Mina vs Parisa", "No losses"]);
    expect(w.waiting.filter((r) => badgeText(r, "waiting") === "Bye").map((r) => r.key)).toEqual(["W2-2", "W2-3"]);
  });
});

describe("every supported roster size", () => {
  it("never shows a match id, an undefined or bracket jargon", () => {
    for (let n = 3; n <= 16; n++) {
      let s = build({ playerCount: n, luckyLoser: n % 2 === 0 });
      const texts: string[] = [];
      for (let guard = 0; guard < 80; guard++) {
          const v = viewOf(s, Array.from({ length: n }, (_, i) => `Player ${i + 1}`));
          const w = whatsOnSections(v);
          const b = byLossesSections(v);
          for (const r of [...w.playingNow, ...w.waiting, ...b.noLosses, ...b.oneLoss, ...b.luckyLoser]) texts.push(rowText(r), badgeText(r, "waiting") ?? "", badgeText(r, "noLosses") ?? "");
          texts.push(...outRows(v).map((o) => o.text), ...resultRows(v).map((r) => r.text));
          texts.push(...v.players.map((p) => playerNext(v, p.index).text));
          for (const e of drawStart(v)) if (e.kind === "bye") texts.push(e.sentence);
          const ready = readyMatches(s);
          if (ready.length === 0) break;
          s = win(s, ready[0].id, (guard % 2) as 0 | 1);
        }
        const bad = texts.filter((t) => /\b(W\d|L\d|L-\d|LL)\b|undefined|\?/.test(t) && !t.includes(" vs ?"));
      expect(texts.length, `${n}`).toBeGreaterThan(20 * n);
      expect(bad, `${n}`).toEqual([]);
        expect(texts.some((text) => text.includes("of a later match")), `${n}`).toBe(false);
      }
  });
});

describe("the running page's tabs and rows", () => {
  it("reads the tab from the URL and defaults by width", () => {
    expect(parseFlowTab("chart")).toBe("chart");
    expect(parseFlowTab(["results", "chart"])).toBe("results");
    expect(parseFlowTab("byLosses")).toBe("byLosses");
    expect(parseFlowTab("Chart")).toBeNull();
    expect(parseFlowTab("nope")).toBeNull();
    expect(parseFlowTab("")).toBeNull();
    expect(parseFlowTab(undefined)).toBeNull();
    expect(parseFlowTab(null)).toBeNull();
    expect(defaultFlowTab(true)).toBe("whatsOn");
    expect(defaultFlowTab(false)).toBe("chart");
  });

  it("words a row's two lines: known names first, then where the unknown side comes from", () => {
    const start = build({ playerCount: 12 });
    const w = whatsOnSections(viewOf(start, TWELVE));
    expect(flowRowLines(w.playingNow[0])).toEqual({ names: ["Babak", "Nazanin"], detail: null });
    expect(flowRowLines(w.waiting[0])).toEqual({ names: ["Reza", null], detail: "winner of Babak vs Nazanin" });
  });

  it("says why a section is empty", () => {
    const start = build({ playerCount: 5, luckyLoser: true });
    const v = viewOf(start, FIVE);
    expect(byLossesEmptyText("noLosses", v)).toBe(NOTHING_HERE);
    expect(byLossesEmptyText("oneLoss", v)).toBe("Nobody here yet. You come here after your first loss.");
    expect(byLossesEmptyText("luckyLoser", v)).toBe("The first two players knocked out play each other. Nobody is out yet.");
    expect(whatsOnEmptyText("playingNow", v)).toBe("Nothing to play right now.");
    expect(whatsOnEmptyText("waiting", v)).toBe("Nobody is waiting: everyone still in is playing.");
  });

  it("says 'Played. See Results.' once the lucky-loser match is done, and the one-loss side is plain empty once played", () => {
    let s = build({ playerCount: 5, luckyLoser: true });
    for (let i = 0; i < 20; i++) {
      const ready = readyMatches(s);
      if (ready.length === 0) break;
      s = win(s, ready[0].id);
    }
    const base = viewOf(s, FIVE);
    const drawn = { ...match(base, "W1-2"), id: "DRAW", status: "done" as const, winner: null, draw: true, scores: null, seq: 99 };
    const v = { ...base, matches: [...base.matches, drawn] };
    expect(v.matches.find((m) => m.bracket === "luckyLoser")?.status).toBe("done");
    expect(byLossesEmptyText("luckyLoser", v)).toBe("Played. See Results.");
    expect(byLossesEmptyText("oneLoss", v)).toBe(NOTHING_HERE);
  });

  it("bolds the winner's name in a result, never a draw's", () => {
    const s = win(build({ playerCount: 12 }), "W1-2", 1);
    const v = viewOf(s, TWELVE);
    const [row] = resultRows(v);
    expect(row.text).toBe("Nazanin beat Babak 7–3");
    expect(splitLeadName(row.text, winnerName(row.match))).toEqual(["Nazanin", " beat Babak 7–3"]);
    expect(splitLeadName("Ali and Sara drew", null)).toEqual(["", "Ali and Sara drew"]);
    expect(splitLeadName("Omid lost to Ali", "Sara")).toEqual(["", "Omid lost to Ali"]);
  });

  it("formats a result's time as '7:40 pm' in local time", () => {
    const at = (h: number, m: number) => new Date(2026, 9, 22, h, m).toISOString();
    expect(resultTime(at(19, 40))).toBe("7:40 pm");
    expect(resultTime(at(0, 5))).toBe("12:05 am");
    expect(resultTime(at(12, 0))).toBe("12:00 pm");
    expect(resultTime(at(9, 7))).toBe("9:07 am");
  });

  it("writes result lines and the notices without match ids", () => {
    let s = win(build({ playerCount: 12 }), "W1-2", 1);
    s = recordDoubleEliminationResult(s, "W1-4", 0);
    const v = viewOf(s, TWELVE);
    const w14 = match(v, "W1-4");
    const [a, b] = w14.players as [{ name: string }, { name: string }];
    expect(resultText(match(v, "W1-2"), v)).toBe("Nazanin beat Babak 7–3");
    expect(resultText(w14, v)).toBe(`${a.name} beat ${b.name} 7-pt`);
    expect(resultNotice("saved", "Ali beat Sara 7–4")).toBe("Saved: Ali beat Sara 7–4.");
    expect(resultNotice("undone", "Ali beat Sara")).toBe("Undone: Ali beat Sara.");
  });

  it("names a result opener from the match's action (§ 8)", () => {
    expect(matchActionVerb({ kind: "open" })).toBe("Enter");
    expect(matchActionVerb(undefined)).toBe("Enter");
    expect(matchActionVerb({ kind: "undo" })).toBe("Undo");
    expect(matchActionVerb({ kind: "undo" }, { skipped: true })).toBe("Undo the draw");
    expect(matchActionVerb({ kind: "undo" }, { skipped: true, drawnSemi: true })).toBe("Draw");
    expect(matchActionVerb({ kind: "locked", blockedBy: ["W2-1"] }, { skipped: true, drawnSemi: true })).toBe("View");
  });

  it("builds a player report from both viewpoints and omits draws and byes", () => {
    let s = build({ playerCount: 5 });
    s = win(s, "W1-2", 1);
    s = win(s, "W2-1", 0);
    const v = viewOf(s, FIVE);
    const report = buildTournamentReport(v);
    expect(report.map(({ player, wins, losses }) => [player.name, wins, losses])).toEqual([
      ["Reza", 1, 0], ["Sara", 1, 1], ["Ali", 0, 1],
    ]);
    expect(report.find((p) => p.player.name === "Sara")?.lines.map((x) => x.text)).toEqual([
      "beat Ali 7–3", "lost to Reza 3–7",
    ]);
    expect(report.every((p) => p.lines.every(({ match }) => match.players.every((slot) => slot !== "bye" && slot !== null)))).toBe(true);
  });

  it("omits drawn and skipped matches from report lines and records", () => {
    let s = build({ playerCount: 8, luckyLoser: true });
    const semiId = s.matches.find((m) => isOneLossSemi(s, m))!.id;
    for (let guard = 0; s.matches.find((m) => m.id === semiId)?.status !== "ready" && guard < 30; guard++) {
      const next = s.matches.find((m) => m.status === "ready");
      if (!next) throw new Error("One-loss semi did not become ready");
      s = win(s, next.id);
    }
    s = recordDraw(s, semiId);
    const semi = s.matches.find((m) => m.id === semiId)!;
    const v = viewOf(s, ["Reza", "Kaveh", "Mina", "Ali", "Sara", "Dara", "Omid", "Hoda"]);
    const report = buildTournamentReport(v);
    expect(resultRows(v).some((row) => row.match.id === semi.id)).toBe(false);
    expect(report.every((player) => player.lines.every((line) => line.match.id !== semi.id))).toBe(true);

    // An explicitly skipped match is also excluded from report records.
    const played = v.matches.find((m) => m.status === "done")!;
    const skipped = { ...v, matches: v.matches.map((m) => m.id === played.id ? { ...m, status: "skipped" as const } : m) };
    expect(resultRows(skipped).some((row) => row.match.id === played.id)).toBe(false);
    expect(buildTournamentReport(skipped).every((player) => player.lines.every((line) => line.match.id !== played.id))).toBe(true);
  });

  it("orders equal win-loss records by player name", () => {
    let s = build({ playerCount: 4 });
    s = win(s, "W1-1", 0);
    s = win(s, "W1-2", 0);
    s = win(s, "W2-1", 1);
    s = win(s, "L1-1", 1);
    const report = buildTournamentReport(viewOf(s, ["Reza", "Kaveh", "Ali", "Mina"]));
    expect(report.filter(({ wins, losses }) => wins === 1 && losses === 1).map(({ player }) => player.name)).toEqual(["Ali", "Reza"]);
  });

  it("uses score, bracket length, or no suffix in that order", () => {
    const v = viewOf(build({ playerCount: 4 }), ["A", "B", "C", "D"]);
    const scored = match(viewOf(win(build({ playerCount: 4 }), "W1-1"), ["A", "B", "C", "D"]), "W1-1");
    const noScore = { ...scored, scores: null };
    expect(playedMatchSuffix(scored, 1, v.tournament)).toBe("3–7");
    expect(playedMatchSuffix(noScore, 0, { ...v.tournament, matchLength: 7 })).toBe("7-pt");
    expect(playedMatchSuffix({ ...noScore, bracket: "losers" }, 0, { ...v.tournament, matchLength: 7, losersMatchLength: null })).toBe("");
    expect(playedMatchSuffix({ ...noScore, bracket: "losers" }, 0, { ...v.tournament, matchLength: 7, losersMatchLength: 5 })).toBe("5-pt");
    expect(playedMatchSuffix({ ...noScore, bracket: "luckyLoser" }, 0, { ...v.tournament, luckyLoserMatchLength: 5 })).toBe("5-pt");
  });
});
