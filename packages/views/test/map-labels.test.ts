import { expect, it } from "vitest";

import { placeLabels } from "../src/geometry/map-labels";

it("names a place left of its dot when another dot blocks the right", () => {
  // 9 Dec: Komyshuvakha's name went unwritten beside Mariupol's dot.
  const labels = placeLabels(
    ["Komyshuvakha", "Mariupol"],
    [
      { x: 300, y: 100 },
      { x: 330, y: 105 },
    ],
    600,
    3
  );
  expect(labels.map((l) => [l.text, l.anchor])).toEqual([
    ["Komyshuvakha", "end"],
    ["Mariupol", "start"],
  ]);
});

it("names places that share one spot, the first on the right", () => {
  // 9 Dec: Riyadh, the Kingdom Tower and the Faisaliah Tower blocked each other's names.
  const labels = placeLabels(
    ["Riyadh", "Kingdom Tower", "Sanaa"],
    [
      { x: 300, y: 100 },
      { x: 301, y: 100 },
      { x: 280, y: 200 },
    ],
    600,
    3
  );
  expect(labels.map((l) => [l.text, l.anchor])).toEqual([
    ["Riyadh", "start"],
    ["Kingdom Tower", "end"],
    ["Sanaa", "start"],
  ]);
});
