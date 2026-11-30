# backgammon-tournament-engine

A framework-free TypeScript engine for running backgammon club tournaments: the double-elimination draw (with optional lucky loser and grand-final reset), results, undo rules, moving players, and seeding. A second entry point turns engine state into a ready-to-render bracket view.

No dependencies, no database, no UI framework. The state is plain JSON, so you store it wherever you like.

> Work in progress (0.x). The API may change between minor versions.

## Install

```sh
npm install @bymeisam/backgammon-tournament-engine
```

## Use

```ts
import { buildVanillaDoubleElimination, recordVanillaResult } from "@bymeisam/backgammon-tournament-engine";
import { engineDisplayView } from "@bymeisam/backgammon-tournament-engine/view";

// Players are indexes (entry order); the array is the seed order.
let state = buildVanillaDoubleElimination([0, 1, 2, 3]);

const ready = state.matches.filter((m) => m.status === "ready").map((m) => m.id); // ["W1-1", "W1-2"]
state = recordVanillaResult(state, ready[0], 0); // side 0 won

const view = engineDisplayView(state, ["Ann", "Bob", "Cy", "Di"], { name: "Club night", matchLength: 7 });
view.readyMatches; // ["W1-2"]
```

- `.`: the engine (`buildVanillaDoubleElimination`, `recordVanillaResult`, `clearVanillaResult`, `recordVanillaMove`, `vanillaMatchActions`, `vanillaStandings`, ...), `moveRules`, seeding helpers and player-count limits.
- `./view`: display types, `engineDisplayView`, and pure helpers for round groups, match rows, flow wording and bracket chart layout.

## Develop

```sh
npm install
npm test          # vitest
npm run typecheck
npm run build     # tsup -> dist/ (ESM + CJS + types)
```

## License

MIT, see [LICENSE](LICENSE). Built by Meisam Ahmadi.
