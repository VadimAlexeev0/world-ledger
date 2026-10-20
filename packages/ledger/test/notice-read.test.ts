import { describe, expect, it } from "vitest";

import { checkRead } from "../src/contracts/check-read";
import type { ResolvedRead } from "../src/contracts/check-read";
import { noticeRead } from "../src/contracts/notice-read";
import type { ReadSubmission } from "../src/contracts/reader";
import { splitSentences } from "../src/sentences";

const body =
  "Ukrainian drones struck an oil terminal in St. Petersburg on Oct. 18. Governor Beglov confirmed the attack, reporting fires at the terminal. On September 10, Axios reported that the prince called the president twice.";
const sentences = splitSentences(body);
const publishedAt = new Date("2026-10-18T16:27:00Z");

type Assertion = ReadSubmission["claims"][number]["assertions"][number];

const assertion = (
  label: string,
  n: number,
  stance: Assertion["stance"] = "asserts",
  via: string[] = []
): Assertion => ({
  actor: null,
  actor_label: label,
  via,
  stance,
  cite: { sentences: [n] },
});

const claim = (
  key: string,
  occurrence: string,
  proposition: string,
  assertions: Assertion[]
) => ({
  key,
  occurrence,
  proposition,
  modality: "fact" as const,
  central: true,
  self_attested: false,
  assertions,
});

const occurrence = (key: string, date: string, precision: "day" | "month") => ({
  key,
  headline: "Drones strike St. Petersburg oil terminal",
  type: "conflict.drone",
  when: { date, precision },
  part_of: null,
  participants: [{ entity: "e1", role: "actor" as const }],
  scheduled: false,
  background: false,
  impact: "medium" as const,
});

const resolve = (beglovSupports: boolean): ResolvedRead => {
  const attack = [assertion("the Kyiv Independent", 1)];
  if (beglovSupports) {
    attack.push(assertion("Governor Beglov", 2, "supports"));
  }
  const read: ReadSubmission = {
    entities: [
      {
        key: "e1",
        ref: null,
        surface: "Ukrainian",
        name: "Ukraine",
        type: "state",
      },
    ],
    occurrences: [
      occurrence("o1", "2026-10-18", "day"),
      occurrence("o2", "2026-09", "month"),
    ],
    claims: [
      claim("c1", "o1", "Ukrainian drones struck an oil terminal", attack),
      claim("c2", "o1", "Fires broke out at the oil terminal", [
        assertion("Governor Beglov", 2),
      ]),
      claim("c3", "o2", "The prince called the president twice", [
        assertion("US officials", 3, "asserts", ["Axios"]),
      ]),
    ],
    claim_links: [],
    relations: [],
  };
  const checked = checkRead(read, {
    final: true,
    body,
    sentences,
    roster: new Set(),
    publishedAt,
  });
  if (!checked.ok) {
    throw new Error(checked.errors.join("; "));
  }
  return checked.read;
};

const notices = (read: ResolvedRead) =>
  noticeRead(read, {
    sentences,
    publishedAt,
    zone: "Europe/Kyiv",
    outlet: "The Kyiv Independent",
  });

describe("noticeRead", () => {
  it("asks for a confirmation to be a stance when no assertion records one", () => {
    const found = notices(resolve(false));
    expect(found.some((n) => n.startsWith("s2 says someone confirms"))).toBe(
      true
    );
  });

  it("stays quiet once the confirming party supports the claim", () => {
    const found = notices(resolve(true));
    expect(found.some((n) => n.startsWith("s2 says someone confirms"))).toBe(
      false
    );
  });

  it("asks for the day when an occurrence is kept to the month its sentence names a day in", () => {
    const found = notices(resolve(true));
    expect(
      found.some(
        (n) =>
          n.startsWith("o2 is dated 2026-09 (month)") &&
          n.includes("2026-09-10")
      )
    ).toBe(true);
  });

  it("does not ask for a day the occurrence already has", () => {
    const found = notices(resolve(true));
    expect(found.some((n) => n.startsWith("o1 is dated"))).toBe(false);
  });
});
