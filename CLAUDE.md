@AGENTS.md

## Claude Code only

- **Start of a session:** read `docs/rules.md` only if the work touches behaviour; list open cards with `gh issue list --repo bymeisam/backgammon-tournament-engine` and tell the user what's open.
- **Before ending a batch:** tests and typecheck green, work committed (not pushed), and tell the user if a release is due (they publish; see AGENTS.md § Releasing) and that On Roll needs the version bump.
- Ask before running `npm publish`, `git push`, or anything that changes GitHub (issues are fine to create or comment on when the user asked for cards).
- On Roll's main Claude session (`~/projects/personal/backgammon-split-error`) orchestrates On Roll and its three coding lanes; don't touch that repo from here except the throwaway check in AGENTS.md § Checking against On Roll.
