import { describe, expect, it } from "vitest";

import { disagreementsOf, stripOf } from "../src/assemble/claims";
import { indexLedger } from "../src/assemble/ledger-index";
import { disputedLine } from "../src/format";
import { emptyRecords } from "../src/records";
import type {
  ClaimRecord,
  ClaimRelationRecord,
  TrustLabel,
} from "../src/records";

const claim = (
  id: string,
  eventId: string,
  label: TrustLabel | null = "contested"
): ClaimRecord => ({
  id,
  eventId,
  proposition: id,
  modality: "factual",
  highImpact: null,
  selfAttested: false,
  central: false,
  quantity: null,
  timeStart: null,
  timePrecision: null,
  label,
  createdAt: 0,
});

const indexOf = (
  claims: ClaimRecord[],
  claimRelations: ClaimRelationRecord[] = []
) =>
  indexLedger(
    { ...emptyRecords(Date.UTC(2026, 11, 9)), claims, claimRelations },
    { stories: [], entities: [], topics: [] }
  );

describe("disagreementsOf", () => {
  // The Yashar–UTJ story read "18 points disputed": 13 were the terms of one leaked draft (9 Dec).
  it("counts the disputed terms of one event as one point", () => {
    const terms = Array.from({ length: 13 }, (_, i) =>
      claim(`term${i}`, "draft")
    );
    const claims = [...terms, claim("lando", "lando"), claim("vote", "vote")];
    const ix = indexOf(claims);
    expect(disagreementsOf(ix, claims)).toBe(3);
    expect(disputedLine(stripOf(ix, claims))).toBe("3 points disputed");
  });

  it("joins disputed claims on different events that are linked as rivals", () => {
    const claims = [claim("a", "one"), claim("b", "two"), claim("c", "three")];
    const ix = indexOf(claims, [
      { claimId: "a", otherClaimId: "b", kind: "contradicts" },
      { claimId: "b", otherClaimId: "c", kind: "refines" },
    ]);
    expect(disagreementsOf(ix, claims)).toBe(2);
  });

  it("leaves out claims that are not disputed", () => {
    const claims = [claim("a", "one", "confirmed"), claim("b", "two", null)];
    const ix = indexOf(claims);
    expect(disagreementsOf(ix, claims)).toBe(0);
    expect(disputedLine(stripOf(ix, claims))).toBeNull();
  });
});
