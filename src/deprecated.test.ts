import { describe, expect, expectTypeOf, it } from "vitest";
import * as engine from "./index";
import * as view from "./view";
import type { DoubleEliminationResult, DoubleEliminationState, EntryArrow, VanillaResult, VanillaState } from "./index";
import type { DoubleEliminationDisplayOptions, EngineDisplayOptions } from "./view";

// The 0.4.0 rename keeps the old names for one release (deprecated.ts).
const RENAMED: Record<string, string> = {
  "buildVanillaDoubleElimination": "buildDoubleElimination",
  "replayVanillaResults": "replayDoubleEliminationResults",
  "replayVanilla": "replayDoubleElimination",
  "parseVanillaResults": "parseDoubleEliminationResults",
  "parseVanillaMoves": "parseDoubleEliminationMoves",
  "recordVanillaDrop": "recordDoubleEliminationDrop",
  "restoreVanillaDrop": "restoreDoubleEliminationDrop",
  "entryArrow": "doubleEliminationEntryArrow",
  "isNewcomerSpot": "isDoubleEliminationNewcomerSpot",
  "visibleSeat": "doubleEliminationVisibleSeat",
  "vanillaMoveAllowed": "doubleEliminationMoveAllowed",
  "recordVanillaMoves": "recordDoubleEliminationMoves",
  "recordVanillaMove": "recordDoubleEliminationMove",
  "recordVanillaResult": "recordDoubleEliminationResult",
  "recordVanillaLuckyLoserResult": "recordDoubleEliminationLuckyLoserResult",
  "recordVanillaWalkover": "recordDoubleEliminationWalkover",
  "clearVanillaResult": "clearDoubleEliminationResult",
  "explicitSkips": "doubleEliminationExplicitSkips",
  "vanillaMatchActions": "doubleEliminationMatchActions",
  "canUndoVanillaResult": "canUndoDoubleEliminationResult",
  "vanillaStandings": "doubleEliminationStandings",
  "movableSpots": "doubleEliminationMovableSpots",
  "targetsFor": "doubleEliminationMoveTargets",
  "canPickForMove": "canPickForDoubleEliminationMove",
  "canMoveTo": "canMakeDoubleEliminationMove"
};

describe("names from before 0.4.0 still work", () => {
  it.each(Object.entries(RENAMED))("%s is %s", (old, now) => {
    expect((engine as Record<string, unknown>)[old]).toBeTypeOf("function");
    expect((engine as Record<string, unknown>)[old]).toBe((engine as Record<string, unknown>)[now]);
  });

  it("vanillaSeedPositions is standardSeedOrder, and the view's engineDisplayView is doubleEliminationDisplayView", () => {
    expect(engine.vanillaSeedPositions).toBe(engine.standardSeedOrder);
    expect(view.engineDisplayView).toBe(view.doubleEliminationDisplayView);
  });

  it("the old type names are the new types", () => {
    expectTypeOf<VanillaState>().toEqualTypeOf<DoubleEliminationState>();
    expectTypeOf<VanillaResult>().toEqualTypeOf<DoubleEliminationResult>();
    expectTypeOf<EntryArrow>().toEqualTypeOf<engine.DoubleEliminationEntryArrow>();
    expectTypeOf<EngineDisplayOptions>().toEqualTypeOf<DoubleEliminationDisplayOptions>();
    const state: VanillaState = engine.buildVanillaDoubleElimination([0, 1, 2, 3]);
    expect(engine.recordDoubleEliminationResult(state, "W1-1", 0).results).toHaveLength(1);
  });
});
