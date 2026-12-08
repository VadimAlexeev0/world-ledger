import { uncitedSentences } from "@world-ledger/domain/contracts/check-read";
import type { ResolvedRead } from "@world-ledger/domain/contracts/check-read";
import { noticeRead } from "@world-ledger/domain/contracts/notice-read";
import {
  checkSchema,
  fileSchema,
  readPartSchema,
  scopeSchema,
} from "@world-ledger/domain/contracts/reader";
import type { FileSubmission } from "@world-ledger/domain/contracts/reader";
import { zoneOf } from "@world-ledger/domain/local-time";
import { z } from "zod";

import type { AgentSpec, Phase } from "../harness/session";
import { readTool, submitTool } from "../harness/tools";
import { precedentsBlock } from "../learning/precedents";
import type { PrecedentCase } from "../learning/precedents";
import {
  checkFiling,
  checkReadPart,
  checkReview,
  keepUnrevised,
} from "./checks";
import { editRecord, finishCheck, startEditing } from "./edit-check";
import { editSchema } from "./edits";
import { lookUp, noteCandidates, readerMemory } from "./memory";
import type { ReaderContext } from "./ports";
import { READER_PROMPTS } from "./prompt";
import type { ReaderPrompts } from "./prompt";
import { renderRecord } from "./record";
import { renderCandidates, renderOpening, renderReview } from "./render";
import { prepareRead } from "./synonyms";

// The reader agent (ARCHITECTURE.md §6): scope, read, file, check. Code checks every submission;
// the check phase's result is what goes to the Ledger writer.

export type { ReaderResult } from "./checks";

const MAX_TURNS = 24;
const MAX_REJECTIONS = 3;

// Lookups take lists: a model tends to make one call per turn, and every turn resends the whole
// conversation, so one call answers everything it wants to know.
const MAX_LOOKUPS = 10;
const queries = z.object({
  queries: z.array(z.string().min(1)).min(1).max(MAX_LOOKUPS),
});
const records = z.object({
  ids: z.array(z.string().min(1)).min(1).max(MAX_LOOKUPS),
});

export interface ReaderSpecOptions {
  // Code's questions in the self-check (notice-read.ts).
  notices?: boolean;
  // The self-check: one submission of patches, or edits verified by code after every call.
  check?: "patch" | "edit";
  // Prompt parts in place of the shipped ones, for trials and the playground.
  prompts?: Partial<ReaderPrompts>;
  // The owner's past corrections of the reader's work, nearest first.
  precedents?: readonly PrecedentCase[];
}

const noticesFor = (ctx: ReaderContext, read: ResolvedRead): string[] =>
  noticeRead(read, {
    sentences: ctx.sentences,
    publishedAt: ctx.doc.publishedAt,
    zone: zoneOf(ctx.doc.source.country),
    outlet: ctx.doc.source.name,
  });

const review = (
  ctx: ReaderContext,
  results: Record<string, unknown>,
  notices: boolean,
  closing: string
) => {
  const read = results.read as ResolvedRead;
  return renderReview(
    read,
    results.file as FileSubmission,
    uncitedSentences(read, ctx.sentences),
    notices ? noticesFor(ctx, read) : [],
    closing
  );
};

const patchCheck = (
  notices: boolean,
  prompts: ReaderPrompts
): Phase<ReaderContext> => ({
  name: "check",
  tier: "work",
  fresh: true,
  enter: (ctx, results) =>
    Promise.resolve(review(ctx, results, notices, prompts.reviewQuestions)),
  giveUp: keepUnrevised,
  submit: submitTool({
    name: "submit_check",
    description: "Confirm the record, or submit fixes.",
    schema: checkSchema,
    check: (input, ctx: ReaderContext, results, memory) =>
      Promise.resolve(checkReview(input, ctx, results, memory)),
  }),
});

const editCheck = (
  notices: boolean,
  prompts: ReaderPrompts
): Phase<ReaderContext> => ({
  name: "check",
  tier: "work",
  fresh: true,
  enter: (ctx, results, memory) => {
    startEditing(results, memory);
    return Promise.resolve(
      review(ctx, results, notices, prompts.editQuestions)
    );
  },
  read: [
    readTool({
      name: "edit_record",
      description:
        "Apply edits to your record: set a field by key and path, add a whole item, remove one, or replace a filing decision. Give every edit in one call; code checks the record again and answers.",
      schema: editSchema,
      run: (input, ctx: ReaderContext, memory) =>
        Promise.resolve(editRecord(input, ctx, memory)),
    }),
  ],
  giveUp: keepUnrevised,
  submit: submitTool({
    name: "finish_check",
    description:
      "End the self-check: the record as it now stands goes to the ledger.",
    schema: z.object({
      reason: z
        .string()
        .optional()
        .describe("What you changed and why, in one sentence, if anything"),
    }),
    check: (input, ctx: ReaderContext, results, memory) =>
      Promise.resolve(finishCheck(input, ctx, results, memory)),
  }),
});

export const makeReaderSpec = ({
  notices = true,
  check = "patch",
  prompts: replaced = {},
  precedents = [],
}: ReaderSpecOptions = {}): AgentSpec<ReaderContext> => {
  const prompts = { ...READER_PROMPTS, ...replaced };
  return {
    agent: "reader",
    system: prompts.system,
    opening: async (ctx, memory) => {
      const roster = await ctx.ports.roster(ctx.doc);
      const m = readerMemory(memory);
      m.roster = roster;
      m.seen = roster.map((e) => e.id);
      return `${renderOpening(ctx.doc, ctx.sentences, roster)}${precedentsBlock(precedents)}`;
    },
    maxTurns: MAX_TURNS,
    maxRejections: MAX_REJECTIONS,
    phases: [
      {
        name: "scope",
        tier: "quick",
        enter: () => Promise.resolve(prompts.scope),
        submit: submitTool({
          name: "submit_scope",
          description: "Submit whether the document is in scope.",
          schema: scopeSchema,
          check: (input) =>
            Promise.resolve(
              input.in_scope
                ? { ok: true, result: input }
                : {
                    ok: true,
                    result: input,
                    stop: { status: "skipped", outcome: input.reason },
                  }
            ),
        }),
      },
      {
        name: "read",
        tier: "work",
        enter: () => Promise.resolve(prompts.read),
        submit: submitTool({
          name: "submit_read",
          description:
            "Submit a part of what the document reports; done on the last part.",
          schema: readPartSchema,
          prepare: prepareRead,
          check: (input, ctx: ReaderContext, _results, memory) =>
            Promise.resolve(checkReadPart(input, ctx, memory)),
        }),
      },
      {
        name: "file",
        tier: "work",
        fresh: true,
        enter: async (ctx, results, memory) => {
          const read = results.read as ResolvedRead;
          const candidates = await ctx.ports.candidates(read, ctx.doc);
          noteCandidates(memory, candidates);
          return `Phase 3 of 4: file. Your record of this document, accepted by code:

<record>
${renderRecord(read)}
</record>

Here is what the ledger holds that this document may belong to.

<candidates>
${renderCandidates(read, candidates)}
</candidates>

${prompts.fileRules}

Decide from the candidates where you can. When they leave you unsure, look up everything you need in one go (each tool takes a list), then call submit_file.`;
        },
        read: [
          readTool({
            name: "search_ledger",
            description:
              "Search the ledger's entities, stories, events and claims, by one to three words per query. Give every query you need at once.",
            schema: queries,
            run: (input, ctx: ReaderContext, memory) =>
              lookUp(memory, input.queries, (q) => ctx.ports.searchLedger(q)),
          }),
          readTool({
            name: "read_record",
            description:
              "Read ledger events (ev_…) with all their claims, or stories (st_…) with their events. Give every ID you need at once.",
            schema: records,
            run: (input, ctx: ReaderContext, memory) =>
              lookUp(memory, input.ids, (id) => ctx.ports.readRecord(id)),
          }),
          readTool({
            name: "search_wikidata",
            description:
              "Search Wikidata by name, for the IDs of entities no match shown fits. Give every name you need at once.",
            schema: queries,
            run: (input, ctx: ReaderContext, memory) =>
              lookUp(memory, input.queries, (q) => ctx.ports.searchWikidata(q)),
          }),
        ],
        submit: submitTool({
          name: "submit_file",
          description: "Submit how this document's record joins the ledger.",
          schema: fileSchema,
          check: (input, _ctx: ReaderContext, results, memory) =>
            Promise.resolve(checkFiling(input, results, memory)),
        }),
      },
      check === "edit"
        ? editCheck(notices, prompts)
        : patchCheck(notices, prompts),
    ],
  };
};

export const readerSpec = makeReaderSpec();
