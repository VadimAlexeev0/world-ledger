import type { Edition } from "@world-ledger/ledger/contracts/story";
import { describe, expect, it } from "vitest";
import type { z } from "zod";

import { storyEditionSchema } from "../src/contract";

// The story editor writes editions to its own type (packages/ledger/src/contracts/story.ts); the
// reader reads them against this contract. The two must stay one shape: each assignment below
// fails the typecheck if either side drifts.
type ContractEdition = z.infer<typeof storyEditionSchema>;
const toContract = (edition: Edition): ContractEdition => edition;
const toEditor = (edition: ContractEdition): Edition => edition;

const edition: Edition = {
  title: "Egypt offers to defend Saudi Arabia",
  template: "conflict",
  status: "developing",
  significance: 3,
  standfirst: [
    {
      text: "[Egypt](ent_egypt) says it would defend Saudi Arabia if asked.",
      cites: ["cl_offer"],
      check: { status: "confirmed" },
    },
    {
      text: "Parliament postponed its vote.",
      cites: ["cl_vote"],
      check: {
        status: "revised",
        reason: "The vote was postponed, not held.",
        before: "Parliament voted to authorise it.",
      },
    },
  ],
  blocks: [{ kind: "sources" }],
  eventHeadlines: { ev_offer: "Egypt offers to defend Saudi Arabia" },
};

describe("the story editor's edition and the reader's contract", () => {
  it("read the same edition, revised sentences included", () => {
    expect(storyEditionSchema.parse(toContract(edition))).toEqual(edition);
    expect(toEditor(storyEditionSchema.parse(edition))).toEqual(edition);
  });
});
