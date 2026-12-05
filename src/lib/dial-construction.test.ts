import { describe, expect, it } from "vitest";
import watchesData from "../../data/watches.json";
import { specCoverage } from "./scrape";
import { computeStanding } from "./scoring";
import { specChapters } from "./specs";
import { Watch } from "./types";
import { normalizeWatchInput } from "./validation";

const watches = watchesData as Watch[];
const base = { brand: "Test", model: "Watch", status: "wishlist", links: [], tags: [] };
const dial = { dialFinish: "lacquer", dialIndices: "applied", handFinish: "heat-blued" };

describe("dial construction fields", () => {
  it("are accepted through the API with a listed value", () => {
    const result = normalizeWatchInput({ ...base, specs: dial });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.specs).toEqual(dial);
  });

  it("reject a value outside the list, so the comparison column keeps one vocabulary", () => {
    const result = normalizeWatchInput({ ...base, specs: { dialFinish: "fancy lacquer" } });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/^specs\.dialFinish must be one of matte, sunray/);
  });

  it("still reject an unknown movement after the select check was generalised", () => {
    const result = normalizeWatchInput({ ...base, specs: { movement: "tourbillon" } });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/^specs\.movement must be one of automatic, manual/);
  });

  it("never change any score, for any watch in the data", () => {
    for (const watch of watches) {
      const withDial = { ...watch, specs: { ...watch.specs, ...dial } };
      expect(computeStanding(withDial, watches)).toEqual(computeStanding(watch, watches));
    }
  });

  it("stay out of autofill coverage, since the scraper never fills them", () => {
    expect(specCoverage(dial)).toMatchObject({ specsFound: 0, specsPossible: 13 });
  });

  it("show in the Crystal & dial chapter, and as gaps when unrecorded", () => {
    const chapter = (specs: Watch["specs"]) => specChapters({ specs }).find((c) => c.id === "dial")!;
    expect(chapter(dial).rows.map((row) => [row.label, row.value])).toEqual([
      ["Dial finish", "lacquer"],
      ["Hour markers", "applied"],
      ["Hands", "heat-blued"],
    ]);
    expect(chapter({}).missing).toEqual(expect.arrayContaining(["Dial finish", "Hour markers", "Hands"]));
  });
});
