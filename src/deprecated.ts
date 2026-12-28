// The names from before 0.4.0, kept for one release so apps can bump first
// and rename when it suits. Each points to its new name; they go in a later
// release. The rename: every export specific to double elimination says so
// (Vanilla... -> DoubleElimination..., and the move rules get the prefix too),
// because more formats (single elimination, maybe Swiss or round robin) are
// coming and each needs its own names.
import type { DoubleEliminationBracket, DoubleEliminationEntryArrow, DoubleEliminationMatch, DoubleEliminationMove, DoubleEliminationResult, DoubleEliminationSide, DoubleEliminationSlot, DoubleEliminationSource, DoubleEliminationStanding, DoubleEliminationState, DoubleEliminationUndoCheck } from "./doubleElimination.engine";
import { buildDoubleElimination, canUndoDoubleEliminationResult, clearDoubleEliminationResult, doubleEliminationEntryArrow, doubleEliminationExplicitSkips, doubleEliminationMatchActions, doubleEliminationMoveAllowed, doubleEliminationStandings, doubleEliminationVisibleSeat, isDoubleEliminationNewcomerSpot, parseDoubleEliminationMoves, parseDoubleEliminationResults, recordDoubleEliminationDrop, recordDoubleEliminationLuckyLoserResult, recordDoubleEliminationMove, recordDoubleEliminationMoves, recordDoubleEliminationResult, recordDoubleEliminationWalkover, replayDoubleElimination, replayDoubleEliminationResults, restoreDoubleEliminationDrop } from "./doubleElimination.engine";
import { canMakeDoubleEliminationMove, canPickForDoubleEliminationMove, doubleEliminationMovableSpots, doubleEliminationMoveTargets } from "./moveRules";
import { standardSeedOrder } from "./seeding";

/** @deprecated Renamed in 0.4.0: use `DoubleEliminationSlot`. */
export type VanillaSlot = DoubleEliminationSlot;
/** @deprecated Renamed in 0.4.0: use `DoubleEliminationSide`. */
export type VanillaSide = DoubleEliminationSide;
/** @deprecated Renamed in 0.4.0: use `DoubleEliminationBracket`. */
export type VanillaBracket = DoubleEliminationBracket;
/** @deprecated Renamed in 0.4.0: use `DoubleEliminationMatch`. */
export type VanillaMatch = DoubleEliminationMatch;
/** @deprecated Renamed in 0.4.0: use `DoubleEliminationResult`. */
export type VanillaResult = DoubleEliminationResult;
/** @deprecated Renamed in 0.4.0: use `DoubleEliminationMove`. */
export type VanillaMove = DoubleEliminationMove;
/** @deprecated Renamed in 0.4.0: use `DoubleEliminationSource`. */
export type VanillaSource = DoubleEliminationSource;
/** @deprecated Renamed in 0.4.0: use `DoubleEliminationState`. */
export type VanillaState = DoubleEliminationState;
/** @deprecated Renamed in 0.4.0: use `DoubleEliminationStanding`. */
export type VanillaStanding = DoubleEliminationStanding;
/** @deprecated Renamed in 0.4.0: use `DoubleEliminationUndoCheck`. */
export type VanillaUndoCheck = DoubleEliminationUndoCheck;
/** @deprecated Renamed in 0.4.0: use `DoubleEliminationEntryArrow`. */
export type EntryArrow = DoubleEliminationEntryArrow;
/** @deprecated Renamed in 0.4.0: use `buildDoubleElimination`. */
export const buildVanillaDoubleElimination = buildDoubleElimination;
/** @deprecated Renamed in 0.4.0: use `replayDoubleEliminationResults`. */
export const replayVanillaResults = replayDoubleEliminationResults;
/** @deprecated Renamed in 0.4.0: use `replayDoubleElimination`. */
export const replayVanilla = replayDoubleElimination;
/** @deprecated Renamed in 0.4.0: use `parseDoubleEliminationResults`. */
export const parseVanillaResults = parseDoubleEliminationResults;
/** @deprecated Renamed in 0.4.0: use `parseDoubleEliminationMoves`. */
export const parseVanillaMoves = parseDoubleEliminationMoves;
/** @deprecated Renamed in 0.4.0: use `recordDoubleEliminationDrop`. */
export const recordVanillaDrop = recordDoubleEliminationDrop;
/** @deprecated Renamed in 0.4.0: use `restoreDoubleEliminationDrop`. */
export const restoreVanillaDrop = restoreDoubleEliminationDrop;
/** @deprecated Renamed in 0.4.0: use `doubleEliminationEntryArrow`. */
export const entryArrow = doubleEliminationEntryArrow;
/** @deprecated Renamed in 0.4.0: use `isDoubleEliminationNewcomerSpot`. */
export const isNewcomerSpot = isDoubleEliminationNewcomerSpot;
/** @deprecated Renamed in 0.4.0: use `doubleEliminationVisibleSeat`. */
export const visibleSeat = doubleEliminationVisibleSeat;
/** @deprecated Renamed in 0.4.0: use `doubleEliminationMoveAllowed`. */
export const vanillaMoveAllowed = doubleEliminationMoveAllowed;
/** @deprecated Renamed in 0.4.0: use `recordDoubleEliminationMoves`. */
export const recordVanillaMoves = recordDoubleEliminationMoves;
/** @deprecated Renamed in 0.4.0: use `recordDoubleEliminationMove`. */
export const recordVanillaMove = recordDoubleEliminationMove;
/** @deprecated Renamed in 0.4.0: use `recordDoubleEliminationResult`. */
export const recordVanillaResult = recordDoubleEliminationResult;
/** @deprecated Renamed in 0.4.0: use `recordDoubleEliminationLuckyLoserResult`. */
export const recordVanillaLuckyLoserResult = recordDoubleEliminationLuckyLoserResult;
/** @deprecated Renamed in 0.4.0: use `recordDoubleEliminationWalkover`. */
export const recordVanillaWalkover = recordDoubleEliminationWalkover;
/** @deprecated Renamed in 0.4.0: use `clearDoubleEliminationResult`. */
export const clearVanillaResult = clearDoubleEliminationResult;
/** @deprecated Renamed in 0.4.0: use `doubleEliminationExplicitSkips`. */
export const explicitSkips = doubleEliminationExplicitSkips;
/** @deprecated Renamed in 0.4.0: use `doubleEliminationMatchActions`. */
export const vanillaMatchActions = doubleEliminationMatchActions;
/** @deprecated Renamed in 0.4.0: use `canUndoDoubleEliminationResult`. */
export const canUndoVanillaResult = canUndoDoubleEliminationResult;
/** @deprecated Renamed in 0.4.0: use `doubleEliminationStandings`. */
export const vanillaStandings = doubleEliminationStandings;
/** @deprecated Renamed in 0.4.0: use `doubleEliminationMovableSpots`. */
export const movableSpots = doubleEliminationMovableSpots;
/** @deprecated Renamed in 0.4.0: use `doubleEliminationMoveTargets`. */
export const targetsFor = doubleEliminationMoveTargets;
/** @deprecated Renamed in 0.4.0: use `canPickForDoubleEliminationMove`. */
export const canPickForMove = canPickForDoubleEliminationMove;
/** @deprecated Renamed in 0.4.0: use `canMakeDoubleEliminationMove`. */
export const canMoveTo = canMakeDoubleEliminationMove;
/** @deprecated Renamed in 0.4.0: use `standardSeedOrder` (from seeding). */
export const vanillaSeedPositions = standardSeedOrder;
