import { describe, expect, it } from "vitest";

import {
  containment,
  estimateJaccard,
  matchKind,
  shingles,
  signature,
  titleSimilarity,
} from "../src/ingest/near-duplicate";

const story = Array.from(
  { length: 30 },
  (_, i) =>
    `Paragraph ${i}: officials in the capital said talks on the ceasefire would resume on day ${i * 7}.`
).join("\n\n");
const other = Array.from(
  { length: 30 },
  (_, i) =>
    `Item ${i}: the central bank left its rate unchanged at ${i}.5 percent, citing sticky inflation.`
).join("\n\n");

describe("same-source copy detection", () => {
  it("treats a re-post with different whitespace and case as a copy", () => {
    const copy = story.toUpperCase().replaceAll("\n\n", "  ");
    expect(
      estimateJaccard(signature(shingles(story)), signature(shingles(copy)))
    ).toBe(1);
    expect(containment(shingles(copy), shingles(story))).toBe(1);
  });

  it("keeps an update that adds reporting", () => {
    const update = `${story}\n\nUPDATE: Negotiators later confirmed that the delegation had left for Doha after an overnight strike on the port killed at least twelve people, according to the regional governor, who called it a deliberate attack on civilian infrastructure.\n\nThe foreign ministry summoned the ambassador on Tuesday.`;
    expect(containment(shingles(update), shingles(story))).toBeLessThan(0.95);
  });

  it("does not consider unrelated stories candidates", () => {
    expect(
      estimateJaccard(signature(shingles(story)), signature(shingles(other)))
    ).toBeLessThan(0.3);
  });

  it("tells a re-titled re-post from different stories over one stub", () => {
    expect(
      titleSimilarity(
        "Digging for Red Line damages gas pipeline, disrupts supply",
        "Digging in Karachi for Red Line damages gas pipeline, disrupts supply"
      )
    ).toBeGreaterThanOrEqual(0.5);
    expect(
      titleSimilarity(
        "Uganda launches Ebola vaccine trial",
        "US: Four killed in Oregon school shooting"
      )
    ).toBeLessThan(0.5);
  });

  it("takes a long body under a new headline for the story re-titled", () => {
    const interview = "Uganda launches Ebola vaccine trial";
    const unrelated = "US: Four killed in Oregon school shooting";
    expect(matchKind(interview, interview, 600)).toBe("copy");
    expect(matchKind(interview, unrelated, 700)).toBe("boilerplate");
    expect(matchKind(interview, unrelated, story.length)).toBe("copy");
  });
});
