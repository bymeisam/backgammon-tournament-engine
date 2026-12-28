# Tournament rules (agreed with the user)

The behaviour spec for this engine. Each section was agreed with the user one at a time (2026-11-21 to 2026-11-24) in On Roll, where it lived as `reports/2026-11-21-tournament-rules-pseudocode.md`; it moved here with the engine. Don't change a rule without the user's say-so.

## Where each section stands (2026-12-01)

| § | Rule | Built in | Notes |
|---|------|----------|-------|
| 1 | Shape: state / dumb chart / moves / results | On Roll #426 (chart), #427 | The chart's drawing stays in each app; this package gives it `chartLayout` and the move lists. |
| 2–3 | Newcomers and the move rule | #427, #428 | `moveRules.ts` (`doubleEliminationMovableSpots`, `doubleEliminationMoveTargets`), `doubleEliminationEntryArrow` / `isDoubleEliminationNewcomerSpot` in the engine. A move swaps entry arrows only. No losers column limit since 0.2.0. |
| 4 | Undo only the last result for both players | #429 | `canUndoDoubleEliminationResult` (now a wrapper over `doubleEliminationMatchActions`). |
| 5 | The fork bug | #427 | History. Fork-invariant property test in `doubleElimination.engine.test.ts`. |
| 6 | Byes are a tag | partly | The engine still builds bye boxes internally (status `"bye"`), but moves follow them back (`doubleEliminationEntryArrow`) so they never rewire the losers chain. Removing bye boxes entirely is not done; check with the user before doing it. |
| 7 | Past moves | n/a | No compatibility work for old tournaments. |
| 8 | Locked matches | #430 | `doubleEliminationMatchActions`: open / undo / locked (+ `blockedBy`). |
| 9 | Walkover | 0.3.0 | `recordDoubleEliminationWalkover`; results carry `walkover: true`, matches in the view `walkover`. |
| 10 | Single elimination | not yet | Agreed 2026-12-28. Its own engine (`singleElimination.engine.ts`); shares only `seeding.ts`. |
| later | "Not played is a draw" | #431 | The user decided: no Not played button; the one-loss semi can be drawn (`recordDoubleEliminationDrop(..., true)`). End still marks open matches skipped. |

Card numbers are On Roll's tracker (`bymeisam/backgammon-tracker`). File paths below that start with `lib/tournament/` now live in `src/` here.

---

## 1. Shape (agreed)

Four separate pieces:

```
STATE    the bracket graph (each box: 2 seats, winnerTo, loserTo) + results, moves, drops in seq order
CHART    completely dumb: draws the boxes, connectors, names and lists it is given
         (moved marks, standings, finished, movable, targets) and reports taps.
         No tournament logic inside it.
MOVES    movable(state) -> spots; targets(state, from) -> spots; place(state, from, to) -> state
RESULTS  recordResult(state, box, winner) -> state  (fixed routes; a second loss means out)
```

The move UI is today's Edit on the chart, fed two lists. The page works out `movable` (when Edit is tapped) and `targets` (once a person is selected), and passes both to the chart as props. The chart only frames what it's given and reports taps; it has no move logic of its own.

## 2. Newcomers (agreed)

```
newcomer(player, bracket) = no result in that bracket   (a bye is not a result)

newcomerSpot(seat) =
  winners: fed by the draw (round 1), or by a bye box passing a drawn player on
  losers:  fed by a drop-down arrow (a winners match's loser),
           or by a losers bye box passing a drop-down player on
  never:   a seat fed by the winner of a real match in the same bracket
```

A newcomer always sits in a newcomer spot, and a newcomer spot is either empty or held by a newcomer.

## 3. Move rule (agreed, simpler than today's `lib/tournament/moveRules.ts`)

```
movable(spot) = newcomer spot, holds a player, its box has no result
                (no column limit on picking)

targets(from) = newcomer spots in the same bracket, box has no result,
                not a bye seat, not `from`
                (no column limit on targets either; see below)
  taken spot -> swap the two players
  empty spot -> move in; the drop-down arrow that fed it now points at the spot they left
```

What follows from it:
- Winners moves are swaps only. An empty winners seat waits for a real match's winner, so it is never a newcomer spot. For example, moving W1-1's player into the empty W2-1 seat that waits for W1-2's winner isn't allowed. A drawn player is swapped with a bye advancer instead.
- The only arrows a move can rewire are drop-down arrows (winners loser → losers seat). The winners tree and the losers chain never change, so the fork stays a fork.
- Changes from today: (a) no empty-seat targets in winners; (b) in losers, no empty seats waiting for a losers-match winner; (c) the column limit now applies only to targets, not to picking.
- **No losers column limit (user, 2026-12-15; built in 0.2.0).** Targets used to be limited to the first two losers columns with an unplayed match. On the 2026-12-14 club night one slow L4 match stopped the director moving a player from L6-1 into the empty L6-2 seat. The limit is gone: any losers newcomer spot is a target, in any column. Rule (b) stays. Known trade-off, accepted "for now": a round-one loser can be swapped into a seat for a later round's loser, skipping losers matches; keeping such moves fair is the director's call.

## 4. Undo (agreed)

A move changes the arrows, not the people. A move is stored as "this drop-down arrow now points at that seat" and it outlives the person.

```
example: W1-3's loser (Ali) dropped to L1-2 seat 0; W1-4's loser (Bob) to L1-1 seat 1
swap Ali and Bob   -> W1-3 loser -> L1-1 seat 1,  W1-4 loser -> L1-2 seat 0
undo W1-3's result -> Ali leaves losers, L1-1 seat 1 is empty again
re-enter W1-3      -> the new loser (Ali or the other player) goes to L1-1 seat 1,
                      Ali's place after the swap; Bob is untouched
```

So undoing a result never undoes a move. The new loser follows the same path the moved player had.

### Which results can be undone (agreed)

```
canUndo(match) = neither of its two players has a recorded result (a winner marked)
                 in a later match, in either bracket
```

The app only knows a match was played once a winner is marked. Sitting in a match with no result, even one being played or disputed right now, counts as free.

Example: A beat B; then B beat C. A–B can't be undone until B–C is undone. The same holds for the winner: if A–D has a winner marked, A–D comes first. If A–D has no result yet, A–B can be undone. Nothing is ever cleared automatically; you undo backwards, one match at a time. A move is not a result, so it never blocks an undo (section 4).

## 5. The fork bug, found (2026-11-21)

Live tournament 17 "Vba" on Oracle (21 players). Hand-traced by the investigator from the stored rows, not yet run:
- seq 10 swapped two drop-down arrows: fine.
- seq 16 moved a player who reached L3-4 s1 through the hidden bye box L2-8. The swap rewired `L2-8:winner`, a losers-chain arrow.
- seq 18 swapped L3-4 s1 with L3-1 s0, a seat waiting for L2-1's winner. It rewired `L2-1:winner`.
- Cause: the move swap in `recalculate` (`lib/tournament/doubleElimination.engine.ts:280-291`) swaps whatever arrow feeds each seat, whatever its `take`.

The user doesn't want tournament 17 repaired on its own. The rebuild should fix it.

## 6. Byes are a tag (user, 2026-11-21)

A bye has no effect in the engines. It is only a tag for display. There is no bye box that passes a player on. The arrow goes straight to the seat the player lands in (e.g. `W2-7:loser -> L3-4 s1`, tagged "bye"). Today's engine is different: it builds bye boxes (status `bye`, a `"bye"` slot) that route players on, and that is how seq 16 went wrong.

So section 2 gets simpler: the "or by a bye box passing a drawn / drop-down player on" lines go, because the arrow itself feeds the seat.

## 7. Past moves (user, 2026-11-21)

The past is past. No compatibility work for old tournaments: a saved move the new rule forbids is not applied, and the app just tells the user which moves those are. The user's real checks are upcoming tournaments, not tournament 17.

## 8. Locked matches (user, 2026-11-24)

One rule for every action on a match, replacing the per-action "clear later results" paths.

```
locked(match) = either of its two players has a result in a later match
                (a "result" here = a winner marked, a draw, or Not played)

open match            -> enter the winner; Not played / draw where that match allows it
last finished match   -> undo only (free only when it's the last for BOTH players)
locked match          -> nothing; the sheet is read-only with "Undo X first."
```

Example on one path: 1 and 3 have results, 5 is open. 1 is locked (its player went on to 3), 3 can be undone, 5 gets the normal options. Once 5 has a result, 3 locks. If 3's other player already has a result in 6, 3 is locked even while 5 is open.

What follows from it (user, 2026-11-24):
- **No change winner.** Fixing a result is undo, then tap the right winner.
- **No Undo move.** Putting a player back is another move, through the move rule (§ 3).
- **Not played / draw** count as a result: locked the same way; when free, the option is restore.
- **End** marks the open matches Not played and never clears a result (a post-replay check refuses rather than clears).
- **Reopen** after a last-result finish: "undo the last result" instead of "change it".
- Nothing ever clears later results automatically.
- **Not now, maybe later (user, 2026-11-24):** fixing a score or the lucky-loser match length on a saved result (same winner). With change winner gone, a score typo on a locked match can't be fixed. Not urgent.

## 9. Walkover (user, 2026-12-28)

For a player who leaves early, doesn't turn up, or can't play a match. The director marks it one match at a time; the engine never does it by itself.

```
walkover(match, goesThrough) = a result like any other, marked as a walkover:
  the player who goes through follows the winner's path,
  the other follows the loser's path (drops to losers, or is out after a second loss)
  no score
```

What follows from it:
- **It's a result.** Replay, undo (§ 4), locked matches (§ 8) and moves (§ 3) treat it as a result, nothing new.
- **It doesn't count as a win.** The bracket is the same as for a real win; the mark is for apps to show it differently and to leave it out of stats such as win counts and the ANZBGF report.
- **The engine doesn't know a player has gone.** Their later matches look normal until the director marks each one a walkover. The player can still be moved in losers like anyone else.
- **Two walkovers put a player out**, so they can land in the lucky-loser match. The director fixes that with the existing lucky-loser pick; nothing new.
- **The final:** if the unbeaten player walks over, a reset is needed and the director marks it a walkover too. No special case.
- **Both players gone:** the director picks who goes through.
- **Not the same as Not played:** Not played means nobody goes through and the path stops (End, the drawn semi). A walkover means one player goes through.
- **Wording:** "Walkover: A goes through".
- **Saved tournaments replay the same:** a result without the mark is a normal result.

## 10. Single elimination (user, 2026-12-28)

A separate engine: a knockout. Lose once and you're out; the last player left wins. It knows nothing about double elimination, and a tournament is saved and replayed on its own. Only pure helpers are shared (seeding, where byes go). The view is each app's job.

```
STATE    the players in seed order (seed 1 first) + results, moves in seq order
BRACKET  size = the next power of two (5 players -> 8, 17 -> 32), standard seed order;
         the missing seeds are byes, so byes go to the top seeds
RESULTS  recordResult(state, match, winner) -> state; the loser is out
```

What follows from it:
- **Byes are a tag (§ 6).** No bye matches: a player with a bye starts in their round-two seat, marked as having had a bye.
- **Results, undo and locked matches** work as in double elimination (§ 4, § 8): undo only a match neither of whose players has a result in a later match; nothing is cleared by itself.
- **Walkover** as in § 9: the player who goes through follows the winner's path, no score, not a win. Both players gone: the director picks who goes through.
- **Moves** as in winners (§ 3): a player with no result yet can swap with another player with no result yet, both matches unplayed. That's the round-one draw, plus a player sitting in round two by a bye: the director can swap anyone, byes included (user, 2026-12-28). Swaps only; an empty seat waits for a real match's winner, so it's never a target.
- **Places:** 1st the winner, 2nd the final's loser, joint 3rd the two semi-final losers (no third-place match), joint 5th the quarter-final losers, joint 9th, and so on. A player's place is known as soon as they're out.
- **Not in it for now:** End / Not played (walkovers cover a player leaving), a third-place match, the lucky loser.

## Still open

- Lab repro of the bug for the before shots: 19–21 players, play W1-14 and W2-7, move L3-4 s1 into L2-1 s1.
- Results engine and chart: confirm that nothing changes beyond the split above.
