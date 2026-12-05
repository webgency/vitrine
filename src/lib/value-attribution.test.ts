import { describe, expect, it } from "vitest";
import watchesData from "../../data/watches.json";
import { computeStanding, formatValueAttribution, ValueAttribution, valueAttribution } from "./scoring";
import { Watch } from "./types";

const watches = watchesData as Watch[];

// The anOrdain Model 1 Fabrik as listed (anordain.com, 2026-12-04): a G101 in a
// 38 x 46 x 11mm case, sapphire, 50m. Its specs sit near par except depth.
const fabrik: Watch = {
  id: "fabrik",
  brand: "anOrdain",
  model: "Model 1 Fabrik",
  status: "wishlist",
  scoringCategory: "dress",
  price: { amount: 1888, currency: "USD" },
  links: [],
  specs: {
    caseDiameterMm: 38,
    lugToLugMm: 46,
    caseThicknessMm: 11,
    movement: "automatic",
    caliber: "La Joux-Perret G101",
    powerReserveHours: 68,
    waterResistanceM: 50,
    crystal: "Sapphire with three layers of anti-reflective coating",
  },
  qualityFlags: { arLayers: 3, braceletIncluded: false },
  tags: ["dress"],
  dateAdded: "2026-12-04",
};

const points = (attribution: ValueAttribution | undefined, part: string) =>
  attribution!.contributions.find((c) => c.part === part)!.points;

describe("value attribution", () => {
  it("reproduces production's value for every watch, and the standing carries it exactly when it has a value", () => {
    for (const watch of watches) {
      const standing = computeStanding(watch, watches);
      if (standing.valueScore === undefined) {
        expect(valueAttribution(watch)).toBeUndefined();
        expect(standing.valueAttribution).toBeUndefined();
      } else {
        expect(valueAttribution(watch)!.valueScore).toBeCloseTo(standing.valueScore, 9);
        expect(standing.valueAttribution!.valueScore).toBeCloseTo(standing.valueScore, 9);
      }
    }
  });

  it("names the spec that costs the value", () => {
    expect(formatValueAttribution(valueAttribution(fabrik)!)).toBe(
      "\u22127 vs par: water resistance \u22124, case profile \u22122, movement \u22121"
    );
  });

  it("stays unrated when a core input is missing, rather than attributing nothing to it", () => {
    const noCrystal = { ...fabrik, specs: { ...fabrik.specs, crystal: undefined } };
    expect(valueAttribution(noCrystal)).toBeUndefined();
    expect(computeStanding(noCrystal, [noCrystal]).valueAttribution).toBeUndefined();
  });

  it("says when the 0-100 clamp hides part of the gap", () => {
    const dear = { ...fabrik, price: { amount: 1888 * 64, currency: "USD" } };
    const attribution = valueAttribution(dear)!;
    expect(attribution.valueScore).toBe(0);
    expect(attribution.clamped).toBe(true);
    expect(attribution.gapPoints).toBeLessThan(-50);
    expect(valueAttribution(fabrik)!.clamped).toBe(false);
  });
});

// DURABILITY_MAX_VALUE_COST in rubrics.ts: durability costs at most one price doubling.
describe("durability capped at one price doubling", () => {
  it("charges a 50m watch about 4 points against its 100m twin, not the 14 a full third did", () => {
    expect(points(valueAttribution(fabrik), "water resistance")).toBeCloseTo(-4.3, 1);
    expect(valueAttribution(fabrik)!.valueScore).toBeCloseTo(0.433, 3);
    const twin = valueAttribution({ ...fabrik, specs: { ...fabrik.specs, waterResistanceM: 100 } })!;
    expect((twin.valueScore - valueAttribution(fabrik)!.valueScore) * 100).toBeCloseTo(4.3, 1);
  });

  it("caps the whole durability span at 10 points", () => {
    const worst = valueAttribution({ ...fabrik, specs: { ...fabrik.specs, waterResistanceM: 30, crystal: "Mineral" } });
    expect(points(worst, "water resistance") + points(worst, "crystal")).toBeCloseTo(-10, 9);
  });

  it("keeps the price slope at 10 points per doubling", () => {
    const at = valueAttribution(fabrik)!.valueScore;
    const atDouble = valueAttribution({ ...fabrik, price: { amount: 1888 * 2, currency: "USD" } })!.valueScore;
    expect((at - atDouble) * 100).toBeCloseTo(10, 9);
  });

  it("costs nothing at 100m with sapphire, and never lifts a watch", () => {
    for (const watch of watches) {
      const attribution = valueAttribution(watch);
      if (!attribution) continue;
      const durability = points(attribution, "water resistance") + points(attribution, "crystal");
      expect(durability).toBeLessThanOrEqual(0);
      expect(durability).toBeGreaterThanOrEqual(-10 - 1e-9);
      const full = (watch.specs.waterResistanceM ?? 0) >= 100 && /sapphire/i.test(watch.specs.crystal ?? "") && !/coated|mineral/i.test(watch.specs.crystal ?? "");
      if (full) expect(durability).toBeCloseTo(0, 9);
    }
  });
});
