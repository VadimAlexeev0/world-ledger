import { expect, it } from "vitest";

import { relationGroups } from "../src/relation-groups";
import { relationViewSchema } from "../src/views/base";
import type { RelationView } from "../src/views/base";

const chip = (id: string) => ({ id, name: id, type: "state", image: null });

const tie = (subject: string, type: string, object: string): RelationView =>
  relationViewSchema.parse({
    id: `${subject}-${type}-${object}`,
    subject: chip(subject),
    type,
    object: chip(object),
    validFrom: null,
    validTo: null,
    standing: "established",
    claimIds: [],
    disputedBy: [],
    proposed: false,
  });

it("names the page's entity once per group, not on every row", () => {
  const groups = relationGroups(
    [
      tie("North Korea", "allied_with", "Russia"),
      tie("Russia", "at_war_with", "Ukraine"),
      tie("Rosstat", "part_of", "Russia"),
      tie("Russia", "allied_with", "China"),
      tie("Vladimir Putin", "holds_office", "Russia"),
      tie("State Duma", "part_of", "Russia"),
      tie("Russia", "part_of", "BRICS"),
      tie("Moscow", "located_in", "Russia"),
    ],
    { id: "Russia", name: "Russia" }
  );
  expect(groups.map((g) => [g.label, g.rows.map((r) => r.other.name)])).toEqual(
    [
      // A two-way tie gathers both directions under the page's side.
      ["Allied with", ["North Korea", "China"]],
      ["At war with", ["Ukraine"]],
      ["Part of Russia", ["Rosstat", "State Duma"]],
      ["Holds office in Russia", ["Vladimir Putin"]],
      ["Part of", ["BRICS"]],
      ["Located in Russia", ["Moscow"]],
    ]
  );
});
