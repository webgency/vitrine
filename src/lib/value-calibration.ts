import { valueAttribution, ValueAttribution } from "./scoring";
import { Watch } from "./types";

// ---------------------------------------------------------------------------
// Value experiment, read by scripts/calibrate-scoring.ts. Nothing in the app
// reads this file, so production scores are unchanged.
//
// Durability capped at one price doubling. Value moves 10 points per price
// doubling (rubrics.ts, PAR), but durability enters value as a full third of
// the gap with a par of 1.00, so its range is 33 points: 3.3 doublings. A 50m
// dress watch loses 14 points against its 100m twin, valued as if it cost 2.7x
// as much, for a spec that costs a maker almost nothing to change. Across the
// collection that lands on whole categories: dress watches and chronographs,
// rated mostly 30-50m, lost 13-16 points on average, the kind of category bias
// the 2026-10-11 single-scale par was built to remove.
// ---------------------------------------------------------------------------

/**
 * Under the proposal, the most durability can cost a watch's value: 0.10, the
 * value of one price doubling. That is what the full span costs, from 30m with
 * a mineral crystal to 100m with sapphire, so 50m with sapphire (durability
 * 0.57) costs about 4 points instead of 14.
 *
 * Movement and case profile keep their weight of one third each, so the price
 * slope stays at 10 points per doubling: durability has no slope (its par is
 * 1.00 at every price), so scaling it changes what a spec costs, not what a
 * doubling costs. It still can only cost a watch, never lift it.
 */
export const DURABILITY_MAX_VALUE_COST = 0.1;

/** Value under the capped-durability proposal, split into its parts. */
export function cappedValueAttribution(watch: Watch): ValueAttribution | undefined {
  return valueAttribution(watch, { durabilityMaxCost: DURABILITY_MAX_VALUE_COST });
}
