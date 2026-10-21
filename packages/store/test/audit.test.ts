import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import type { ResolvedFinding } from "@world-ledger/ledger/contracts/audit";
import type {
  Edition,
  EditionSentence,
} from "@world-ledger/ledger/contracts/story";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { applyAudit } from "../src/audit/apply";
import type { AuditOutcome } from "../src/audit/apply";
import { decideProposal } from "../src/audit/decide";
import { correct } from "../src/correct";
import { fileDocument } from "../src/filing/file";
import { filingOf, loadFixture, receiptOf, seedDocument } from "./helpers";

// The auditor's write: safe fixes applied in one batch beside corrections that can undo them, the
// rest proposed to the owner, and a replay that writes nothing.

let local: LocalD1;
let storyId = "";
let claimA = "";
let claimB = "";
let entityId = "";
let entityType = "";
let eventId = "";

const confirmed = (text: string, cite: string): EditionSentence => ({
  text,
  cites: [cite],
  check: { status: "confirmed" },
});

const edition = (): Edition => ({
  title: "A story",
  template: "conflict",
  status: "developing",
  significance: 2,
  standfirst: [confirmed("The first sentence.", claimA)],
  blocks: [
    {
      kind: "facts",
      title: "What happened",
      sentences: [confirmed("The second sentence.", claimB)],
    },
  ],
  eventHeadlines: {},
});

beforeEach(async () => {
  local = await localD1();
  const fixture = loadFixture("anadolu-haiku");
  await seedDocument(local, fixture);
  const filed = receiptOf(await fileDocument(local.db, filingOf(fixture)));
  storyId = filed.touched.story?.[0] ?? "";
  claimA = filed.ids["c1"] ?? "";
  claimB = filed.ids["c2"] ?? "";
  eventId = filed.touched.event?.[0] ?? "";
  entityId = filed.ids["e1"] ?? "";
  const row = await local.db.get<{ type: string }>(
    sql`select type from entity where id = ${entityId}`
  );
  entityType = row?.type ?? "";
  await local.db
    .run(sql`insert into edition (subject_kind, subject_id, revision, body)
    values ('story', ${storyId}, 1, ${JSON.stringify(edition())})`);
  await local.db.run(sql`update story set revision = 1 where id = ${storyId}`);
});

afterEach(async () => {
  await local.dispose();
});

const findings = (): ResolvedFinding[] => [
  {
    check: "misstated_standing",
    about: [{ kind: "claim", id: claimB }],
    note: "States the toll as fact, though one side gives it",
    safe: true,
    fix: {
      kind: "prose",
      at: { list: "block", block: 0, index: 0 },
      before: confirmed("The second sentence.", claimB),
      after: [confirmed("The second sentence, fixed.", claimB)],
    },
  },
  {
    check: "broken_relation",
    about: [{ kind: "entity", id: entityId }],
    note: "The wrong type",
    safe: true,
    fix: {
      kind: "retype",
      entityId,
      before: entityType as "state",
      after: entityType === "place" ? "state" : "place",
    },
  },
  {
    check: "incoherent_link",
    about: [{ kind: "claim", id: claimA }],
    note: "Rival accounts",
    safe: true,
    fix: {
      kind: "relink",
      claimId: claimA,
      otherId: claimB,
      relation: "competes",
    },
  },
  {
    check: "duplicate",
    about: [{ kind: "event", id: eventId }],
    note: "One event filed twice",
    safe: false,
    fix: { kind: "merge", record: "event", fromId: eventId, intoId: eventId },
  },
];

const receipt = (outcome: AuditOutcome) => {
  if (!("receipt" in outcome)) {
    throw new Error(outcome.invalid.join("; "));
  }
  return outcome.receipt;
};

const stored = async () => {
  const row = await local.db.get<{ body: string }>(
    sql`select body from edition where subject_id = ${storyId} and revision = 1`
  );
  return JSON.parse(row?.body ?? "{}") as Edition;
};

const factsOf = (e: Edition) => {
  const [block] = e.blocks;
  return block?.kind === "facts" ? block.sentences : [];
};

const correctionLines = () =>
  local.db.all<{ headline: string; visibility: string }>(
    sql`select headline, visibility from feed_entry where kind = 'correction'
      and story_id = ${storyId} order by created_at, id`
  );

const lineVisibility = async () => {
  const lines = await correctionLines();
  return lines.map((l) => l.visibility);
};

const typeOf = async () => {
  const row = await local.db.get<{ type: string }>(
    sql`select type from entity where id = ${entityId}`
  );
  return row?.type;
};

describe("applyAudit", () => {
  it("applies safe fixes, proposes the rest, and writes nothing on a replay", async () => {
    const write = { sessionId: "ses_audit", storyId, findings: findings() };
    const done = receipt(await applyAudit(local.db, write));
    expect([done.applied, done.proposed, done.replayed]).toEqual([3, 1, false]);
    const [sentence] = factsOf(await stored());
    expect(sentence?.text).toBe("The second sentence, fixed.");
    // A fix after publishing is a dated correction, and readers see it in the feed.
    expect(sentence?.check).toEqual({
      status: "corrected",
      reason: "States the toll as fact, though one side gives it",
      before: "The second sentence.",
      at: expect.any(Number),
    });
    expect(await correctionLines()).toEqual([
      {
        headline: "States the toll as fact, though one side gives it",
        visibility: "visible",
      },
    ]);
    expect(await typeOf()).not.toBe(entityType);
    const links = await local.db.all<{ kind: string }>(
      sql`select kind from claim_relation where claim_id = ${claimA} and other_claim_id = ${claimB}`
    );
    expect(links).toEqual([{ kind: "competes" }]);
    const statuses = await local.db.all<{ status: string; n: number }>(
      sql`select status, count(*) as n from correction group by status order by status`
    );
    expect(statuses).toEqual([
      { status: "applied", n: 3 },
      { status: "proposed", n: 1 },
    ]);
    const again = receipt(await applyAudit(local.db, write));
    expect(again.replayed).toBe(true);
    const total = await local.db.get<{ n: number }>(
      sql`select count(*) as n from correction`
    );
    expect(total?.n).toBe(4);
  });

  it("lets the owner undo an applied prose fix and retype exactly", async () => {
    receipt(
      await applyAudit(local.db, {
        sessionId: "ses_audit",
        storyId,
        findings: findings(),
      })
    );
    const undo = await correct(local.db, {
      key: "undo-prose",
      author: "owner",
      subject: { kind: "story", id: storyId },
      action: "undo",
      reason: null,
    });
    expect("receipt" in undo).toBe(true);
    expect(factsOf(await stored())).toEqual([
      confirmed("The second sentence.", claimB),
    ]);
    // The correction never stood, so its line leaves the feed with it.
    expect(await lineVisibility()).toEqual(["hidden"]);
    await correct(local.db, {
      key: "undo-type",
      author: "owner",
      subject: { kind: "entity", id: entityId },
      action: "undo",
      reason: null,
    });
    expect(await typeOf()).toBe(entityType);
  });
});

const proposals = (): ResolvedFinding[] => [
  {
    check: "duplicate",
    about: [{ kind: "claim", id: claimA }],
    note: "One proposition filed twice",
    safe: false,
    fix: {
      kind: "relink",
      claimId: claimA,
      otherId: claimB,
      relation: "same_as",
    },
  },
  {
    check: "misattribution",
    about: [{ kind: "claim", id: claimB }],
    note: "No document makes this claim",
    safe: false,
    fix: { kind: "hide", subject: { kind: "claim", id: claimB } },
  },
];

const proposed = () =>
  local.db.all<{ id: string; action: string }>(
    sql`select id, action from correction where status = 'proposed' order by action`
  );

const decide = (
  key: string,
  correctionId: string,
  decision: "approve" | "reject"
) => decideProposal(local.db, { key, author: "owner", correctionId, decision });

describe("decideProposal", () => {
  it("approves a hide the owner can undo, rejects a merge, and writes nothing on a replay", async () => {
    receipt(
      await applyAudit(local.db, {
        sessionId: "ses_audit",
        storyId,
        findings: proposals(),
      })
    );
    const [merge, hide] = await proposed();
    expect([merge?.action, hide?.action]).toEqual(["audit_edit", "hide"]);
    const approved = await decide("d1", hide?.id ?? "", "approve");
    expect("receipt" in approved && approved.receipt.touched.claim).toEqual([
      claimB,
    ]);
    const hidden = await local.db.get<{ v: string }>(
      sql`select visibility as v from claim where id = ${claimB}`
    );
    expect(hidden?.v).toBe("hidden");
    await decide("d2", merge?.id ?? "", "reject");
    const statuses = await local.db.all<{ status: string }>(
      sql`select status from correction order by status`
    );
    expect(statuses.map((r) => r.status)).toEqual(["applied", "rejected"]);
    const again = await decide("d1", hide?.id ?? "", "approve");
    expect("receipt" in again && again.receipt.replayed).toBe(true);
    await correct(local.db, {
      key: "undo-hide",
      author: "owner",
      subject: { kind: "claim", id: claimB },
      action: "undo",
      reason: null,
    });
    const shown = await local.db.get<{ v: string }>(
      sql`select visibility as v from claim where id = ${claimB}`
    );
    expect(shown?.v).toBe("visible");
  });

  it("gives a withdrawn event a line in the feed, which an undo takes away", async () => {
    const event = await local.db.get<{ headline: string }>(
      sql`select headline from event where id = ${eventId}`
    );
    receipt(
      await applyAudit(local.db, {
        sessionId: "ses_audit",
        storyId,
        findings: [
          {
            check: "misattribution",
            about: [{ kind: "event", id: eventId }],
            note: "No document reports this event",
            safe: false,
            fix: { kind: "hide", subject: { kind: "event", id: eventId } },
          },
        ],
      })
    );
    const [hide] = await proposed();
    expect("receipt" in (await decide("d4", hide?.id ?? "", "approve"))).toBe(
      true
    );
    expect(await correctionLines()).toEqual([
      { headline: `Withdrawn: ${event?.headline}`, visibility: "visible" },
    ]);
    await correct(local.db, {
      key: "undo-event",
      author: "owner",
      subject: { kind: "event", id: eventId },
      action: "undo",
      reason: null,
    });
    expect(await lineVisibility()).toEqual(["hidden"]);
    // The owner's own hide writes the same line; a claim's hide writes none.
    await correct(local.db, {
      key: "owner-hide-event",
      author: "owner",
      subject: { kind: "event", id: eventId },
      action: "hide",
      reason: null,
    });
    await correct(local.db, {
      key: "owner-hide-claim",
      author: "owner",
      subject: { kind: "claim", id: claimA },
      action: "hide",
      reason: null,
    });
    expect(await lineVisibility()).toEqual(["hidden", "visible"]);
  });

  it("approves a claim merge with the editor's statements", async () => {
    receipt(
      await applyAudit(local.db, {
        sessionId: "ses_audit",
        storyId,
        findings: proposals().slice(0, 1),
      })
    );
    const [merge] = await proposed();
    const done = await decide("d3", merge?.id ?? "", "approve");
    expect("receipt" in done).toBe(true);
    const row = await local.db.get<{ merged: string | null }>(
      sql`select merged_into as merged from claim where id = ${claimA}`
    );
    expect(row?.merged).toBe(claimB);
  });
});
