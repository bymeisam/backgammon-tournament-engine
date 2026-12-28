# backgammon-tournament-engine: rules for every coding tool

## What this is

`@bymeisam/backgammon-tournament-engine` (MIT, public on npm, 0.x) is the tournament logic for backgammon club nights: the double-elimination draw (optional lucky loser, optional grand-final reset), results, undo, moving players, seeding, standings, and pure helpers that turn engine state into something ready to draw (chart layout, match rows, flow wording).

It was carved out of **On Roll** (the user's backgammon training app, repo `bymeisam/backgammon-split-error`, local `~/projects/personal/backgammon-split-error`) on 2026-12-01 (On Roll cards #458 and #459). On Roll's `lib/tournament/engine/` was deleted; this repo is now the **single source** of the engine.

## Who uses it

1. **On Roll** (`onroll.bymeisam.dev`, `/tournaments` pages). It pins an **exact** version in its `package.json` (today `0.1.0`). Its UI (chart, result sheet, Edit draw, the `/tournaments/lab` page) lives in On Roll, not here.
2. **Other apps** (planned): a separate club tournament app, built in its own folder by its own Claude session, will install this package. Its players are not tech-savvy and use phones at club night; anything the engine says to people must beat pen and paper.

Any change here must keep both working. Before a release, check On Roll still passes with the new version (see § Checking against On Roll).

## Shape of the code

Two entry points (`tsup.config.ts`):

- **`.`** (`src/index.ts`): the engine core.
  - `doubleElimination.engine.ts`: state (`DoubleEliminationState`), `buildDoubleElimination`, `recordDoubleEliminationResult`, `clearDoubleEliminationResult`, `recordDoubleEliminationMove`, drops (`recordDoubleEliminationDrop` / `restoreDoubleEliminationDrop`), `replayDoubleElimination`, standings, match actions, entry arrows.
  - `moveRules.ts`: who may be picked and where they may go (`doubleEliminationMovableSpots`, `doubleEliminationMoveTargets`, `canPickForDoubleEliminationMove`, `canMakeDoubleEliminationMove`, `losersWindow`).
  - `singleElimination.engine.ts`: single elimination (rules § 10), its own engine: state, results, walkover, undo, swaps, standings, replay. Imports only `seeding.ts` (a test checks); it has no view helpers here (each app draws it).
  - `seeding.ts`, `limits.ts`.
- **`./view`** (`src/view.ts`): display shapes and pure view helpers, no drawing.
  - `types.ts` (display shapes), `stateView.ts` (`doubleEliminationDisplayView`: state → display view), `display.ts` (round groups, match rows, places), `flowText.ts` (the English wording for the screens), `chartLayout.ts` + `chart.ts` (where every box and connector sits).
- `deprecated.ts` / `deprecatedView.ts`: the names from before 0.4.0 (`recordVanillaResult`, `VanillaState`, `engineDisplayView`, …), each an alias of its new name. Kept for one release so apps can bump, then rename; remove them in a later minor once On Roll and the club app use the new names.
- **Naming:** every export specific to one format says so (`buildDoubleElimination`, `doubleEliminationMoveTargets`); a new format (single elimination, later maybe Swiss or round robin) gets its own prefix. Shared helpers (`seeding.ts`, `MatchAction`, `MoveSlot`) don't.
- `testView.ts` is a test fixture, not exported.

Some comments still name On Roll paths (`app/tournaments/...`, `lib/tournament/...`). They describe where the code came from or which screen uses it; update them when you touch that code.

## Hard rules

- **Pure and framework-free.** No runtime dependencies, no React, no DB, no network, no `Date.now()` / randomness inside engine logic unless passed in (`shuffle` takes its input). State is plain JSON so callers can store it anywhere.
- **Results are replayed, not mutated in place.** The state keeps results, moves and drops in sequence order; `replayDoubleElimination` rebuilds everything from them. Keep that true: any new action must be stored as an entry that replays.
- **The agreed rules are in `docs/rules.md`.** They were settled with the user one section at a time. Don't change a rule because it's easier to code; raise it with the user first.
- **Every behaviour change gets a test** (vitest, next to the file). `npm test` and `npm run typecheck` must pass before any commit.
- **The public API is what `src/index.ts` and `src/view.ts` export.** Changing or removing an export is a breaking change: during 0.x that means a minor bump (0.1.x → 0.2.0) and a note in the release commit; adding is a patch or minor.
- **Wording in `flowText.ts` is user-facing.** Plain English, short, no jargon a club player wouldn't know. Treat text changes like behaviour changes (tests check them).

## Releasing

1. Change, test, typecheck, build (`npm run build`; `prepublishOnly` runs all three again).
2. Bump `version` in `package.json` (semver as above) and commit.
3. **The user publishes.** npm needs 2FA: the user runs `npm publish` in their own terminal (or `npm publish --otp=<code>`). An agent can't answer the prompt, so never try.
4. In On Roll, bump the exact version, run its tests, commit there. (In On Roll that is done by its own main session; this repo's session just tells the user.)

## Checking against On Roll

Without publishing: `npm run build && npm pack` here, then in a throwaway On Roll worktree `npm install <path-to-tgz>` and run `npx vitest run app/tournaments lib/tournament` and `npx tsc --noEmit`. Never commit the tarball path into On Roll's `package.json`, and never edit On Roll from this repo's session beyond that throwaway check.

## Git and GitHub

- Work happens on `main` (small repo, one person); use a branch for anything that takes several sessions.
- Commit locally when a piece of work is done and tests pass. **Push only when the user asks.** Never force-push, never delete remote branches, never `--no-verify`.
- Cards live in this repo's GitHub issues (`bymeisam/backgammon-tournament-engine`), not On Roll's tracker. On Roll's tracker (`bymeisam/backgammon-tracker`) has the engine's history (cards #418–#431, #458, #459).

## History, if you need the why

`docs/history.md` lists the decisions and where to read more. Don't read On Roll's whole history; grep it for the card number you need.

## Working with the user

- **Say what you think.** Treat every request as if it ended with "what do you think? any suggestions?": agree and say why, push back, or suggest a better way, in a line or two. Don't hold up clear instructions to debate them.
- Discuss ideas first; don't start building from a discussion. For anything bigger than a small fix, write a short plan and wait for an explicit yes.
- Plain English, short sentences, no jargon. Lead with the answer.
- Don't suggest cosmetic nits (wording tweaks, duplicate notices) as next steps.
- Feature ideas from other people are suggestions, not specs: critique them, cut what's not needed, and let the user decide.
