# History: why the engine is the way it is

Short pointers only. The full story is in On Roll (`~/projects/personal/backgammon-split-error`): grep its `PROGRESS.md` and `docs/progress-archive/` for the card number. Cards are in `bymeisam/backgammon-tracker`.

| When | Card | What changed |
|------|------|--------------|
| Oct–Nov 2026 | many | Tournaments built inside On Roll (`lib/tournament/`), tried out in its `/tournaments/lab` page. Design reports: On Roll `reports/2026-10-17-tournament-formats-research.md`, `reports/2026-11-05-tournament-design.md`, `reports/2026-11-06-tournaments-phone-design.md`. |
| 2026-11-20 | #418, #423, #424, #419 | Losers bracket Edit; chart overlap fix in `chartLayout`; first move rules; Move removed from the match sheet (moves happen only in Edit). |
| 2026-11-21 | — | Moving players broke the fork on a live 21-player night. Rules agreed as pseudocode (now `docs/rules.md`). |
| 2026-11-24 | #426–#430 | Rebuild: dumb chart, moves swap entry arrows only, undo only the last result, locked matches (no change winner, no undo move, End never clears). |
| 2026-11-24 | #431 | "Not played is a draw". |
| 2026-12-01 | #458 | Engine carved into its own folder with no outside imports. |
| 2026-12-01 | #459 | Moved to this repo and published as 0.1.0; On Roll installs it. |
| 2026-12-28 | — | 0.2.0: no losers column limit for moves (club night 2026-12-14). 0.3.0: walkover (rules § 9). 0.4.0: exports renamed to say their format (`Vanilla…` → `DoubleElimination…`) ahead of a single-elimination engine; old names kept one release. 0.5.0: single-elimination engine (rules § 10). |

## Decisions that still matter

- **Package, not API.** Other apps get the code (MIT, public npm); there is no hosted engine service to run.
- **On Roll keeps its own UI.** The package has no UI. A dev-only viewer and an AI guide for builders are carded here (see the repo's issues).
