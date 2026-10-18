import { describe, expect, it } from "vitest";

import type { StreamItem } from "../src/lib/api-types";
import { labelReasons } from "../src/lib/reasons";
import { groupStream, parseLabelChange } from "../src/lib/stream";

const event = (id: string) =>
  ({ id, title: `Event ${id}` }) as StreamItem["event"];

const item = (
  id: string,
  eventId: string,
  at: string,
  kind: StreamItem["update"]["kind"] = "claims"
): StreamItem => ({
  update: { id, kind, headline: `Headline ${id}`, createdAt: new Date(at) },
  event: event(eventId),
});

describe("groupStream", () => {
  it("collapses an event's updates within a day at its newest position", () => {
    const days = groupStream([
      item("u3", "e1", "2026-10-18T17:00:00Z"),
      item("u2", "e2", "2026-10-18T16:00:00Z", "created"),
      item("u1", "e1", "2026-10-18T15:00:00Z", "assessment"),
      item("u0", "e1", "2026-10-17T10:00:00Z"),
    ]);
    expect(days).toHaveLength(2);
    expect(days[0]?.entries.map((e) => e.event.id)).toEqual(["e1", "e2"]);
    expect(days[0]?.entries[0]).toMatchObject({
      created: false,
      developments: [expect.objectContaining({ id: "u3" })],
      labelChanges: [expect.objectContaining({ id: "u1" })],
    });
    expect(days[0]?.entries[1]?.created).toBe(true);
    expect(days[1]?.entries[0]?.developments.map((d) => d.id)).toEqual(["u0"]);
  });
});

describe("parseLabelChange", () => {
  it("reads the new label and the claim from an assessment headline", () => {
    expect(
      parseLabelChange("Now corroborated: Protesters torched the office.")
    ).toEqual({
      label: "corroborated",
      text: "Protesters torched the office.",
    });
    expect(parseLabelChange("Toll rises to 19")).toEqual({
      label: null,
      text: "Toll rises to 19",
    });
  });
});

describe("labelReasons", () => {
  it("states the evidence in a reader's words", () => {
    expect(
      labelReasons({
        independent_corroboration: "none",
        evidence_proximity: "official",
        contestation: "material",
        incentive_alignment: "self_serving",
        self_attested: true,
        specificity: "medium",
        plausibility: "medium",
        contradicted_against_interest: false,
      })
    ).toEqual([
      "Rests on one original source, however many outlets relay it.",
      "The best evidence is a statement by an authority or organization.",
      "Disputed by a party able to know.",
      "The claim serves the party making it.",
      "It is the party's own statement or act, so it is never more than corroborated.",
    ]);
    expect(labelReasons(null)).toEqual([]);
  });
});
