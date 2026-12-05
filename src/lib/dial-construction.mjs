// How a dial and its hands are made, as the brand states it. Recorded for
// reading and comparison only: no score reads these fields.
//
// Kept out of scoring on purpose (measured 2026-12-04 over the collection's
// retailer pages). Only about 42% of pages state how the dial is made at all,
// and 2 of 97 say anything about the hands, so a dimension built on them would
// rate most watches on nothing and, like caseCraft, value would measure how
// much had been written down. Worse, the words don't separate the work:
// "lacquer" covers a factory-lacquered Longines and a Son Mai dial with ten
// hours of handwork, "guilloché" covers stamped, CNC and hand-turned, and
// "enamel" appears on dials around $1k. A tier table would score the vocabulary.
// What a dial is worth to you is your design rating, which sits beside value
// on the quadrant chart already.
//
// The hand-turned and grand feu entries exist for when a brand says so. A page
// that only says "guilloché" or "enamel" gets the plain entry: picking the
// costlier one on looks alone would record a guess as a fact.
//
// Plain .mjs so scripts/validate-data.mjs can check stored values under bare
// Node; specs.ts reads the same lists for the form and the API validator.

export const DIAL_FINISHES = [
  "matte",
  "sunray",
  "grained / sandblasted",
  "gradient / fumé",
  "textured / embossed",
  "guilloché",
  "guilloché, hand-turned",
  "lacquer",
  "enamel",
  "grand feu enamel",
  "stone / meteorite",
  "open-worked",
];

/** The hour markers. A printed minute track beside applied markers is still "applied". */
export const DIAL_INDICES = ["applied", "printed", "sandwich"];

export const HAND_FINISHES = ["heat-blued", "diamond-cut / faceted", "polished", "painted"];
