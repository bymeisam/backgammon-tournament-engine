// The ./view names from before 0.4.0, kept for one release (see deprecated.ts).
import type { DoubleEliminationDisplayOptions } from "./stateView";
import { doubleEliminationDisplayView } from "./stateView";

/** @deprecated Renamed in 0.4.0: use `doubleEliminationDisplayView`. */
export const engineDisplayView = doubleEliminationDisplayView;
/** @deprecated Renamed in 0.4.0: use `DoubleEliminationDisplayOptions`. */
export type EngineDisplayOptions = DoubleEliminationDisplayOptions;
