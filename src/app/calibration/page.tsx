import CalibrationWorkspace from "@/components/CalibrationWorkspace";
import { getBenchmarks } from "@/lib/calibration-store";
import { RUBRIC_CATEGORIES } from "@/lib/rubrics";
import { computeStanding, deriveCategory } from "@/lib/scoring";
import { getWatches } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function CalibrationPage() {
  const [watches, benchmarks] = await Promise.all([getWatches(), getBenchmarks()]);
  const scored = watches.flatMap((watch) => {
    const standing = computeStanding(watch, watches);
    const category = deriveCategory(watch);
    if (standing.valueScore === undefined || !category) return [];
    return [{
      watch,
      category,
      value: Math.round(standing.valueScore * 100),
      wearability: standing.dimensions.wearability ? Math.round(standing.dimensions.wearability.raw * 100) : undefined,
    }];
  });
  // The lowest, middle and highest value in each category: a short set that
  // still shows whether a category is scored too high or too low as a whole,
  // which is where the category allowances and par could go wrong, rather
  // than whichever watches a single rule happens to move most.
  const candidates = RUBRIC_CATEGORIES.flatMap((category) => {
    const group = scored.filter((entry) => entry.category === category).sort((a, b) => a.value - b.value);
    const picks = [group[0], group[Math.floor(group.length / 2)], group[group.length - 1]];
    return picks.filter((entry, index) => entry && picks.indexOf(entry) === index);
  });

  return <CalibrationWorkspace candidates={candidates} initialBenchmarks={benchmarks} />;
}
