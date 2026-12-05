/**
 * Read-only report of how production scoring lands by category, and how the
 * judgments saved on /calibration line up with it. It never writes
 * data/watches.json. Run with: npm run calibrate:scoring
 *
 * Value is compared across categories, so the number to watch is the spread of
 * category means: a rule that moves one category's mean far from the others
 * (as the durability weight once did to dress watches) shows up here before it
 * shows up in a ranking. Proposed rules are prototyped by editing this script
 * against a copy of the engine, then adopted into scoring.ts.
 */
import watchesData from "../data/watches.json";
import benchmarksData from "../data/scoring-benchmarks.json";
import { ScoringBenchmark } from "../src/lib/calibration-store";
import { RUBRIC_CATEGORIES } from "../src/lib/rubrics";
import { computeStanding, deriveCategory, landedPriceUsd } from "../src/lib/scoring";
import { Watch } from "../src/lib/types";

const watches = watchesData as Watch[];
const benchmarks = benchmarksData as ScoringBenchmark[];

const mean = (xs: number[]) => xs.reduce((sum, x) => sum + x, 0) / xs.length;
const median = (xs: number[]) => {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const pearson = (xs: number[], ys: number[]) => {
  const mx = mean(xs);
  const my = mean(ys);
  let covariance = 0;
  let vx = 0;
  let vy = 0;
  xs.forEach((x, i) => {
    covariance += (x - mx) * (ys[i] - my);
    vx += (x - mx) ** 2;
    vy += (ys[i] - my) ** 2;
  });
  return covariance / Math.sqrt(vx * vy);
};
const round1 = (x: number) => Number(x.toFixed(1));

const rows = watches.flatMap((watch) => {
  const standing = computeStanding(watch, watches);
  const price = landedPriceUsd(watch);
  if (standing.valueScore === undefined || standing.qualityScore === undefined || !price) return [];
  return [{
    id: watch.id,
    watch: `${watch.brand} ${watch.model}`,
    category: deriveCategory(watch),
    value: standing.valueScore * 100,
    quality: standing.qualityScore * 100,
    wearability: standing.dimensions.wearability ? standing.dimensions.wearability.raw * 100 : undefined,
    logPrice: Math.log2(price),
  }];
});

const byCategory = RUBRIC_CATEGORIES.flatMap((category) => {
  const group = rows.filter((row) => row.category === category);
  if (!group.length) return [];
  const profiles = group.flatMap((row) => (row.wearability === undefined ? [] : [row.wearability]));
  return [{
    category,
    n: group.length,
    meanValue: round1(mean(group.map((row) => row.value))),
    medianValue: round1(median(group.map((row) => row.value))),
    meanCaseProfile: profiles.length ? round1(mean(profiles)) : "—",
  }];
});
const categoryMeans = byCategory.map((row) => row.meanValue);

console.log("\nScoring calibration — production data is unchanged\n");
console.log("Value and case profile by category:");
console.table(byCategory);
console.table([{
  valued: rows.length,
  medianValue: round1(median(rows.map((row) => row.value))),
  categorySpread: round1(Math.max(...categoryMeans) - Math.min(...categoryMeans)),
  corrWithQuality: Number(pearson(rows.map((row) => row.value), rows.map((row) => row.quality)).toFixed(2)),
  corrWithLogPrice: Number(pearson(rows.map((row) => row.value), rows.map((row) => row.logPrice)).toFixed(2)),
}]);

const judged = benchmarks.flatMap((benchmark) => {
  const row = rows.find((candidate) => candidate.id === benchmark.watchId);
  if (!row || (!benchmark.value && !benchmark.wearability)) return [];
  return [{
    watch: row.watch,
    category: row.category ?? "—",
    value: Math.round(row.value),
    valueJudgment: benchmark.value ?? "—",
    caseProfile: row.wearability === undefined ? "—" : Math.round(row.wearability),
    caseProfileJudgment: benchmark.wearability ?? "—",
  }];
});
if (judged.length) {
  console.log("Saved judgments against current scores:");
  console.table(judged);
} else {
  console.log("No judgments saved yet. Judge the current scores on /calibration.");
}
