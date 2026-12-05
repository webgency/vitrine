import { describe, expect, it } from "vitest";
import watchesData from "../../data/watches.json";
import { computeStanding, formatValueAttribution, ValueAttribution, valueAttribution } from "./scoring";
import { Watch } from "./types";
import { cappedValueAttribution } from "./value-calibration";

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
    expect(points(valueAttribution(fabrik), "water resistance")).toBeCloseTo(-14.4, 1);
    expect(formatValueAttribution(valueAttribution(fabrik)!)).toBe(
      "−17 vs par: water resistance −14, case profile −2, movement −1"
    );
  });

  it("stays unrated when a core input is missing, rather than attributing nothing to it", () => {
    const noCrystal = { ...fabrik, specs: { ...fabrik.specs, crystal: undefined } };
    expect(valueAttribution(noCrystal)).toBeUndefined();
    expect(computeStanding(noCrystal, [noCrystal]).valueAttribution).toBeUndefined();
    expect(cappedValueAttribution(noCrystal)).toBeUndefined();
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

describe("durability capped at one price doubling (calibration experiment)", () => {
  it("cuts the 50m penalty from 14 points to about 4", () => {
    expect(points(cappedValueAttribution(fabrik), "water resistance")).toBeCloseTo(-4.3, 1);
    expect(cappedValueAttribution(fabrik)!.valueScore).toBeCloseTo(0.433, 3);
  });

  it("caps the whole durability span at 10 points", () => {
    const worst = cappedValueAttribution({ ...fabrik, specs: { ...fabrik.specs, waterResistanceM: 30, crystal: "Mineral" } });
    expect(points(worst, "water resistance") + points(worst, "crystal")).toBeCloseTo(-10, 9);
  });

  it("keeps the price slope at 10 points per doubling", () => {
    const at = cappedValueAttribution(fabrik)!.valueScore;
    const atDouble = cappedValueAttribution({ ...fabrik, price: { amount: 1888 * 2, currency: "USD" } })!.valueScore;
    expect((at - atDouble) * 100).toBeCloseTo(10, 9);
  });

  it("never lowers a watch's value, and leaves 100m-with-sapphire watches unchanged", () => {
    for (const watch of watches) {
      const current = valueAttribution(watch);
      const capped = cappedValueAttribution(watch);
      if (!current || !capped) continue;
      expect(capped.valueScore).toBeGreaterThanOrEqual(current.valueScore - 1e-12);
      const full = (watch.specs.waterResistanceM ?? 0) >= 100 && /sapphire/i.test(watch.specs.crystal ?? "");
      if (full && !current.clamped) expect(capped.valueScore).toBeCloseTo(current.valueScore, 9);
    }
  });
});
