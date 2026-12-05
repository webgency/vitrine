/**
 * Read-only comparison of production scoring with proposed calibration rules.
 * It never writes data/watches.json. Run with: npm run calibrate:scoring
 */
import watchesData from "../data/watches.json";
import benchmarksData from "../data/scoring-benchmarks.json";
import { ScoringBenchmark } from "../src/lib/calibration-store";
import { calibrationScore } from "../src/lib/scoring-calibration";
import { computeStanding, deriveCategory, formatValueAttribution, landedPriceUsd, valueAttribution } from "../src/lib/scoring";
import { cappedValueAttribution, DURABILITY_MAX_VALUE_COST } from "../src/lib/value-calibration";
import { Watch } from "../src/lib/types";

const watches = watchesData as Watch[];
const benchmarks = benchmarksData as ScoringBenchmark[];
const rows = watches.flatMap((watch) => {
  const current = computeStanding(watch, watches);
  const proposed = calibrationScore(watch);
  if (current.valueScore === undefined || proposed.valueScore === undefined) return [];
  return [{
    watch: `${watch.brand} ${watch.model}`,
    currentValue: Math.round(current.valueScore * 100),
    proposedValue: Math.round(proposed.valueScore * 100),
    change: Math.round((proposed.valueScore - current.valueScore) * 100),
    currentQuality: Math.round((current.qualityScore ?? 0) * 100),
    proposedQuality: Math.round((proposed.qualityScore ?? 0) * 100),
    currentWearability: current.dimensions.wearability ? Math.round(current.dimensions.wearability.raw * 100) : "—",
    proposedWearability: proposed.wearabilityScore === undefined ? "—" : Math.round(proposed.wearabilityScore * 100),
  }];
});

const largestIncreases = [...rows].sort((a, b) => b.change - a.change).slice(0, 10);
const largestDecreases = [...rows].sort((a, b) => a.change - b.change).slice(0, 10);
const spinnaker = rows.filter((row) => /Spinnaker Croft Mid-Size/i.test(row.watch));
const averageChange = rows.reduce((sum, row) => sum + row.change, 0) / rows.length;
const distribution = {
  compared: rows.length,
  averageChange: Number(averageChange.toFixed(1)),
  increased: rows.filter((row) => row.change > 0).length,
  unchanged: rows.filter((row) => row.change === 0).length,
  decreased: rows.filter((row) => row.change < 0).length,
};

console.log("\nScoring calibration — production data is unchanged\n");
console.log("Collection-wide bias check:");
console.table([distribution]);
console.log("Largest proposed increases:");
console.table(largestIncreases);
console.log("Largest proposed decreases:");
console.table(largestDecreases);
console.log("Spinnaker focus:");
console.table(spinnaker);
if (benchmarks.length) {
  const judgments = benchmarks.reduce((summary, benchmark) => {
    if (benchmark.value) summary[`value ${benchmark.value}`] = (summary[`value ${benchmark.value}`] ?? 0) + 1;
    if (benchmark.wearability) summary[`wearability ${benchmark.wearability}`] = (summary[`wearability ${benchmark.wearability}`] ?? 0) + 1;
    return summary;
  }, {} as Record<string, number>);
  console.log("Saved human judgments:");
  console.table(judgments);
} else {
  console.log("No human judgments saved yet. Complete /calibration before adopting the proposal.");
}
console.log(`Compared ${rows.length} scored watches. Positive change means the proposal scores higher.`);

// ---------------------------------------------------------------------------
// Value experiment: durability capped at one price doubling, with each
// watch's value attributed to the specs that move it
// (src/lib/value-calibration.ts). Separate from the thickness experiment
// above: both start from production, neither includes the other.
// ---------------------------------------------------------------------------

const valueRows = watches.flatMap((watch) => {
  const current = valueAttribution(watch);
  const capped = cappedValueAttribution(watch);
  const quality = computeStanding(watch, watches).qualityScore;
  const priceUsd = landedPriceUsd(watch);
  if (!current || !capped || quality === undefined || priceUsd === undefined) return [];
  return [{ watch, category: deriveCategory(watch) ?? "uncategorized", priceUsd, quality, current, capped }];
});

const round1 = (n: number) => Number(n.toFixed(1));
const round2 = (n: number) => Number(n.toFixed(2));
const mean = (xs: number[]) => xs.reduce((sum, x) => sum + x, 0) / xs.length;
const median = (xs: number[]) => {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const pearson = (xs: number[], ys: number[]) => {
  const mx = mean(xs);
  const my = mean(ys);
  const cov = xs.reduce((sum, x, i) => sum + (x - mx) * (ys[i] - my), 0);
  const vx = xs.reduce((sum, x) => sum + (x - mx) ** 2, 0);
  const vy = ys.reduce((sum, y) => sum + (y - my) ** 2, 0);
  return cov / Math.sqrt(vx * vy);
};
const rankOf = (values: number[]) => {
  const ranks: number[] = [];
  values
    .map((value, index) => [value, index] as const)
    .sort((a, b) => b[0] - a[0])
    .forEach(([, index], position) => (ranks[index] = position + 1));
  return ranks;
};

const currentValues = valueRows.map((row) => row.current.valueScore * 100);
const cappedValues = valueRows.map((row) => row.capped.valueScore * 100);
const logPrices = valueRows.map((row) => Math.log2(row.priceUsd));
const qualities = valueRows.map((row) => row.quality * 100);
const currentRanks = rankOf(currentValues);
const cappedRanks = rankOf(cappedValues);
const tracks = (rule: string, values: number[]) => ({
  rule,
  median: round1(median(values)),
  "corr with log price": round2(pearson(logPrices, values)),
  "corr with quality": round2(pearson(qualities, values)),
  "above par (>50)": values.filter((value) => value > 50).length,
});

console.log(`\n\nValue experiment: durability capped at ${DURABILITY_MAX_VALUE_COST * 100} points (one price doubling)\n`);
console.log("What value tracks (the 2026-10-11 calibration judged the slope on these two):");
console.table([tracks("current", currentValues), tracks("capped durability", cappedValues)]);

console.log("Category bias: mean value by category");
const categories = [...new Set(valueRows.map((row) => row.category))].sort();
console.table(categories.map((category) => {
  const rows = valueRows.filter((row) => row.category === category);
  const current = mean(rows.map((row) => row.current.valueScore * 100));
  const capped = mean(rows.map((row) => row.capped.valueScore * 100));
  return { category, n: rows.length, current: round1(current), capped: round1(capped), change: round1(capped - current) };
}));

const movers = valueRows
  .map((row, index) => ({
    row,
    index,
    change: (row.capped.valueScore - row.current.valueScore) * 100,
    rankMove: currentRanks[index] - cappedRanks[index],
  }))
  .sort((a, b) => b.change - a.change);
console.log(
  `Unchanged: ${movers.filter((mover) => Math.abs(mover.change) < 0.05).length} of ${movers.length} ` +
  "(100m with sapphire already, or clamped at 0/100). The rule can only raise a score."
);

console.log("\nLargest increases, each watch's value explained under both rules:");
for (const { row, index, change, rankMove } of movers.slice(0, 12)) {
  console.log(`\n  ${row.watch.brand} ${row.watch.model} (${row.category}, $${Math.round(row.priceUsd)}, ${row.watch.specs.waterResistanceM}m)`);
  console.log(
    `    value ${Math.round(row.current.valueScore * 100)} → ${Math.round(row.capped.valueScore * 100)} (+${change.toFixed(1)}), ` +
    `rank ${currentRanks[index]} → ${cappedRanks[index]} (${rankMove >= 0 ? "up" : "down"} ${Math.abs(rankMove)})`
  );
  console.log(`    current: ${formatValueAttribution(row.current)}`);
  console.log(`    capped:  ${formatValueAttribution(row.capped)}`);
}

console.log("\nLargest rank drops (overtaken, though their own score is unchanged or up):");
console.table([...movers].sort((a, b) => a.rankMove - b.rankMove).slice(0, 8).map(({ row, index, rankMove }) => ({
  watch: `${row.watch.brand} ${row.watch.model}`,
  value: Math.round(row.capped.valueScore * 100),
  rank: `${currentRanks[index]} → ${cappedRanks[index]}`,
  move: rankMove,
  explained: formatValueAttribution(row.capped),
})));

const valueJudgments = benchmarks.filter((benchmark) => benchmark.value && benchmark.value !== "fair");
if (valueJudgments.length) {
  let agree = 0;
  for (const judgment of valueJudgments) {
    const row = valueRows.find((candidate) => candidate.watch.id === judgment.watchId);
    if (!row) continue;
    const moved = row.capped.valueScore - row.current.valueScore;
    // "too-low" wants the score up. The cap only raises scores, so a
    // "too-high" judgment agrees only when the cap leaves that watch alone.
    if ((judgment.value === "too-low" && moved > 0.005) || (judgment.value === "too-high" && moved <= 0.005)) agree += 1;
  }
  console.log(`\nSaved value judgments the cap moves toward: ${agree} of ${valueJudgments.length}`);
} else {
  console.log("\nNo saved value judgments to check the cap against. Rate a few in /calibration first.");
}
