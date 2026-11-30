// Seeding helpers for elimination brackets. Pure functions, no DB.

/** Smallest power of two that is >= n (n >= 1). */
export function bracketSize(n: number): number {
  let size = 1;
  while (size < n) size *= 2;
  return size;
}

/**
 * Standard bracket seed order for a power-of-two size, 1-based seeds:
 * order(1) = [1], order(2k) replaces each seed s of order(k) with
 * [s, 2k + 1 - s]. Consecutive pairs are the round-1 matches, so for 16:
 * 1v16, 8v9, 4v13, 5v12, 2v15, 7v10, 3v14, 6v11. With fewer players than
 * slots, the missing high seeds are byes, which therefore go to the top seeds.
 */
export function standardSeedOrder(size: number): number[] {
  if (!Number.isInteger(size) || size < 1 || (size & (size - 1)) !== 0) {
    throw new Error(`Bracket size must be a power of two, got ${size}`);
  }
  let order = [1];
  while (order.length < size) {
    const next = order.length * 2;
    order = order.flatMap((s) => [s, next + 1 - s]);
  }
  return order;
}

/** Fisher-Yates shuffle into a new array. `rng` returns [0, 1). */
export function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
