import { describe, expect, it } from "vitest";

import { checkJudgePart } from "../src/contracts/check-judge";
import type { JudgeContext } from "../src/contracts/check-judge";
import { checkWrite, rivalPairs } from "../src/contracts/check-write";
import { judgePartSchema } from "../src/contracts/editor";
import type { ClaimJudgement, WriteSubmission } from "../src/contracts/editor";
import { noticeWrite } from "../src/contracts/notice-write";
import {
  danglingReferences,
  faultsInFixes,
  reviseDraft,
  withRevisions,
} from "../src/contracts/review-write";
import {
  dueClaims,
  evidenceByClaim,
  settleJudgements,
} from "../src/contracts/settle-judge";
import { keyStory } from "../src/contracts/story";
import { evidenceKey, labelOf } from "../src/evidence";
import type { JudgedDimensions } from "../src/trust";
import type { TrustLabel } from "../src/vocabulary";
import { storyView } from "./story-fixture";

const judgement = (
  claim: string,
  extra: Partial<ClaimJudgement> = {}
): ClaimJudgement => ({
  claim,
  self_attested: false,
  independent_corroboration: "none",
  evidence_proximity: "official",
  incentive_alignment: "self_serving",
  contestation: "none",
  specificity: "high",
  plausibility: "medium",
  contradicted_against_interest: false,
  enemy_losses: false,
  ...extra,
});

const judgeContext = (view = storyView()): JudgeContext => ({
  view,
  keys: keyStory(view),
  due: dueClaims(view),
});

// A regroup part's errors, joined; empty when it is accepted.
const regroupErrors = (
  regroups: { event: string; story: string; title?: string }[]
) => {
  const verdict = checkJudgePart(
    { judgements: [], regroups: regroups.map((r) => ({ ...r, why: "x" })) },
    judgeContext()
  );
  return verdict.ok ? "" : verdict.errors.join(" ");
};

// The fixture's related story as an older one, a day past its edition, sharing these parties.
const olderRelated = (shared: string[]) => {
  const view = storyView();
  return {
    ...view,
    related: view.related.map((r) => ({
      ...r,
      revision: 3,
      editedAt: view.loadedAt - 86_400_000,
      shared,
    })),
  };
};

describe("keys", () => {
  it("keys events oldest first, claims by event and assertions by claim", () => {
    const keys = keyStory(storyView());
    expect(keys.key.get("ev_strike")).toBe("ev1");
    expect(keys.key.get("ev_vote")).toBe("ev2");
    expect(keys.key.get("ev_dup")).toBe("ev3");
    expect(keys.key.get("cl_civilian")).toBe("cl1");
    expect(keys.key.get("cl_postponed")).toBe("cl6");
    expect(keys.key.get("st_a")).toBe("st1");
    expect(keys.key.get("st_b")).toBe("st2");
    expect(keys.id.get("en1")).toBe("ent_aram");
  });
});

describe("evidence", () => {
  it("keeps a claim's key when another outlet repeats the same speaker through the same reporter", () => {
    const view = storyView();
    const claim = view.claims.find((c) => c.id === "cl_toll");
    const evidence = evidenceByClaim(view).get("cl_toll") ?? [];
    const [first] = evidence;
    if (!(claim && first)) {
      throw new Error("the fixture lacks cl_toll or its evidence");
    }
    const repeated = [...evidence, { ...first, source: { ...first.source } }];
    expect(evidenceKey(claim, repeated, [])).toBe(
      evidenceKey(claim, evidence, [])
    );
    expect(
      evidenceKey(claim, evidence, [{ claimId: "cl_x", kind: "competes" }])
    ).not.toBe(evidenceKey(claim, evidence, []));
  });

  it("holds corroboration to what the backing allows", () => {
    const evidence = evidenceByClaim(storyView()).get("cl_toll") ?? [];
    const { label, dimensions } = labelOf(
      {
        ...judgement("cl2", {
          independent_corroboration: "cross_bloc",
          evidence_proximity: "primary",
        }),
      },
      evidence,
      { modality: "fact", rivals: [] }
    );
    expect(dimensions.independent_corroboration).toBe("none");
    expect(label).toBe("unverified");
  });

  it("settles labels, assessments and relation labels from the judgements", () => {
    const view = storyView();
    const settled = settleJudgements(view, {
      judgements: [
        {
          claimId: "cl_postponed",
          dimensions: {
            ...judgement("cl6", {
              self_attested: true,
              independent_corroboration: "cross_bloc",
              incentive_alignment: "neutral",
            }),
          },
          incentives: [],
          rationale: "",
        },
      ],
      relinks: [
        {
          claimId: "cl_struck2",
          otherId: "cl_struck",
          kind: "same_as",
          rationale: "",
        },
      ],
      merges: [],
      moves: [],
    });
    expect(settled.labels.get("cl_postponed")).toBe("corroborated");
    expect(settled.labels.has("cl_struck2")).toBe(false);
    // rules-7 asks the judge nothing new, so judgements keep their rules-6 key.
    expect(settled.assessments[0]?.evidenceKey).toMatch(/^rules-6:/u);
    expect(settled.relations).toEqual([
      { relationId: "rel_1", label: "unverified" },
    ]);
  });
});

describe("judge phase", () => {
  it("keeps parts until every due claim is judged", () => {
    const ctx = judgeContext();
    const first = checkJudgePart(
      { judgements: [judgement("cl1"), judgement("cl2")] },
      ctx
    );
    expect(first.ok && first.remaining).toEqual(["cl3", "cl4", "cl5", "cl6"]);
    const early = checkJudgePart(
      { judgements: [judgement("cl3")], done: true },
      ctx,
      first.ok ? first.result : undefined
    );
    expect(early.ok).toBe(false);
    const last = checkJudgePart(
      {
        judgements: ["cl3", "cl4", "cl5", "cl6"].map((c) => judgement(c)),
        done: true,
      },
      ctx,
      first.ok ? first.result : undefined
    );
    expect(last.ok && last.remaining).toEqual([]);
    expect(last.ok && last.result.judgements).toHaveLength(6);
  });

  it("refuses a later part that adds nothing, naming the claims still owed", () => {
    const ctx = judgeContext();
    const first = checkJudgePart(
      { judgements: [judgement("cl1"), judgement("cl2")] },
      ctx
    );
    // A submission sent inside an "arguments" object reaches the check as an empty part.
    const empty = checkJudgePart(
      { judgements: [] },
      ctx,
      first.ok ? first.result : undefined
    );
    expect(empty.ok ? [] : empty.errors).toEqual([
      "this part judged no new claim and changed nothing; send done and judgements as the submission's own fields, not inside another object, and judge the next ones: cl3, cl4, cl5, cl6",
    ]);
    // The first part may judge nothing: it is for duplicates.
    expect(checkJudgePart({ judgements: [] }, ctx).ok).toBe(true);
  });

  it("refuses a count of the enemy's losses judged self-attested (rules-6)", () => {
    const verdict = checkJudgePart(
      {
        judgements: [
          judgement("cl1", { enemy_losses: true, self_attested: true }),
        ],
      },
      judgeContext()
    );
    expect(verdict.ok ? "" : verdict.errors.join(" ")).toContain(
      "a count of the enemy's losses is an allegation about another party, so self_attested is false"
    );
    const fixed = checkJudgePart(
      { judgements: [judgement("cl1", { enemy_losses: true })] },
      judgeContext()
    );
    expect(fixed.ok).toBe(true);
  });

  it("rejects keys the story does not have", () => {
    const verdict = checkJudgePart(
      { judgements: [judgement("cl99")] },
      judgeContext()
    );
    expect(verdict).toEqual({
      ok: false,
      errors: ["judgements[0]: cl99 is not a claim key shown to you"],
    });
  });

  it("merges young duplicates, across stories too, and drops a merged claim's judgement", () => {
    const verdict = checkJudgePart(
      {
        judgements: ["cl1", "cl2", "cl3", "cl4", "cl5", "cl6"].map((c) =>
          judgement(c)
        ),
        relinks: [
          { claim: "cl4", other: "cl3", kind: "same_as", why: "same strike" },
        ],
        merges: [
          { kind: "event", from: "ev3", into: "ev1", why: "same strike" },
          { kind: "story", from: "st2", into: "st1", why: "same story" },
        ],
        moves: [{ claim: "cl6", event: "ev1", why: "test" }],
      },
      judgeContext()
    );
    expect(verdict.ok).toBe(true);
    if (verdict.ok) {
      expect(verdict.result.judgements.map((j) => j.claimId)).not.toContain(
        "cl_struck2"
      );
      expect(
        verdict.result.merges.map((m) => [m.kind, m.fromId, m.intoId])
      ).toEqual([
        ["event", "ev_dup", "ev_strike"],
        ["story", "st_b", "st_a"],
      ]);
      expect(verdict.result.moves).toEqual([
        { claimId: "cl_postponed", eventId: "ev_strike", rationale: "test" },
      ]);
    }
  });

  it("keeps one proposition on one event: claims on different events merge only with their events", () => {
    const verdict = checkJudgePart(
      {
        judgements: ["cl1", "cl2", "cl3", "cl4", "cl5"].map((c) =>
          judgement(c)
        ),
        // cl6, the postponement, is on the vote's event; cl3 on the strike's.
        relinks: [{ claim: "cl6", other: "cl3", kind: "same_as", why: "x" }],
      },
      judgeContext()
    );
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) {
      expect(verdict.errors.join(" ")).toContain("are on different events");
    }
  });

  it("leaves records an edition has shown to the auditor", () => {
    const view = { ...storyView(), editedAt: storyView().loadedAt - 1000 };
    const verdict = checkJudgePart(
      {
        judgements: [],
        relinks: [{ claim: "cl4", other: "cl3", kind: "same_as", why: "same" }],
        merges: [{ kind: "story", from: "st2", into: "st2", why: "x" }],
      },
      judgeContext(view)
    );
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) {
      expect(verdict.errors[0]).toContain("not marked new");
      expect(verdict.errors[1]).toContain('give into "st1"');
    }
  });

  // architecture.md §6 (owner, 9 Dec 2026): the editor organises stories.
  it("regroups an event of this story to a related story or a new one", () => {
    const verdict = checkJudgePart(
      {
        judgements: [],
        regroups: [
          {
            event: "ev2",
            story: "new",
            title: "Veloria's parliament votes on the war",
            why: "another situation",
          },
        ],
      },
      judgeContext()
    );
    expect(verdict.ok && verdict.result.regroups).toEqual([
      {
        eventId: "ev_vote",
        storyId: null,
        title: "Veloria's parliament votes on the war",
        rationale: "another situation",
      },
    ]);
    const toRelated = checkJudgePart(
      { judgements: [], regroups: [{ event: "ev2", story: "st2", why: "x" }] },
      judgeContext()
    );
    expect(toRelated.ok && toRelated.result.regroups[0]?.storyId).toBe("st_b");
  });

  it("refuses a regroup of another story's event, of every event, or without a title", () => {
    expect(
      regroupErrors([{ event: "ev3", story: "new", title: "A working title" }])
    ).toContain("is not an event of this story");
    expect(
      regroupErrors([
        { event: "ev1", story: "st2" },
        { event: "ev2", story: "st2" },
      ])
    ).toContain("every event of this story would move out");
    expect(regroupErrors([{ event: "ev2", story: "new" }])).toContain(
      "working title"
    );
    expect(regroupErrors([{ event: "ev2", story: "st1" }])).toContain(
      "is this story"
    );
  });

  it("merges an older related story only when it shares a party", () => {
    const merge = {
      judgements: [],
      merges: [{ kind: "story" as const, from: "st2", into: "st1", why: "x" }],
    };
    expect(checkJudgePart(merge, judgeContext(olderRelated(["Aram"]))).ok).toBe(
      true
    );
    const apart = checkJudgePart(merge, judgeContext(olderRelated([])));
    expect(apart.ok ? "" : apart.errors.join(" ")).toContain("shares no party");
  });
});

const goodDraft = (): WriteSubmission => ({
  title: "Veloria says Kestrian strike near Aram killed two workers",
  standfirst: [
    {
      text: "Two workers were killed when Kestrian forces struck a fuel depot near Aram, Veloria's defence ministry says.",
      cites: ["cl3", "cl5"],
      links: [
        { text: "Aram", ref: "en1" },
        { text: "Veloria's defence ministry", ref: "en3" },
      ],
    },
    {
      text: "Kestria's military says the site was 'a military logistics hub'.",
      cites: ["cl2"],
      links: [{ text: "Kestria's military", ref: "en2" }],
    },
  ],
  template: "conflict",
  status: "developing",
  significance: 3,
  blocks: [
    {
      kind: "key_figures",
      caption: "The toll",
      items: [{ claim: "cl5", label: "Workers killed" }],
    },
    {
      kind: "facts",
      title: "What happened",
      sentences: [
        {
          text: "Kestrian forces struck a fuel depot near Aram, Veloria's defence ministry says.",
          cites: ["cl3"],
          links: [
            { text: "Aram", ref: "en1" },
            { text: "Veloria's defence ministry", ref: "en3" },
          ],
        },
        {
          text: "The ministry says two workers were killed near Aram.",
          cites: ["cl5"],
          links: [{ text: "Aram", ref: "en1" }],
        },
        {
          text: "Veloria's parliament postponed its vote on emergency powers.",
          cites: ["cl6"],
        },
      ],
    },
    { kind: "timeline", caption: "How it unfolded", events: ["ev1", "ev2"] },
  ],
  headlines: [
    {
      event: "ev1",
      headline: "Kestrian strike near Aram kills two, Veloria says",
    },
  ],
  topics: [{ topic: "tp1" }, { name: "Aram port" }],
});

const writeContext = () => {
  const view = storyView();
  return { view, keys: keyStory(view), gone: new Set<string>() };
};

describe("write phase", () => {
  it("draws an actors block only when a relation joins its entities", () => {
    const ctx = writeContext();
    const keyOf = (id: string) => ctx.keys.key.get(id) ?? id;
    const withActors = (entities: string[]): WriteSubmission => ({
      ...goodDraft(),
      blocks: [
        ...goodDraft().blocks,
        {
          kind: "actors",
          caption: "Key players",
          entities: entities.map(keyOf),
        },
      ],
    });
    const apart = checkWrite(withActors(["ent_aram", "ent_mod"]), ctx);
    expect(apart.ok ? [] : apart.errors.join(" ")).toContain(
      "no relation in the story joins these"
    );
    const joined = checkWrite(withActors(["ent_kestria", "ent_mod"]), ctx);
    expect(joined.ok ? [] : joined.errors).toEqual([]);
  });

  // writing.md §3 (9 Dec): 8 of 14 disputes on prod paired claims the judge never linked.
  it("sets side by side only claims linked as rivals, stored or linked by this edit", () => {
    const ctx = writeContext();
    const keyOf = (id: string) => ctx.keys.key.get(id) ?? id;
    const withDispute = (): WriteSubmission => ({
      ...goodDraft(),
      blocks: [
        ...goodDraft().blocks,
        {
          kind: "rival_accounts",
          caption: "Where accounts differ",
          disputes: [
            {
              question: "What did Kestria hit near Aram?",
              accounts: [
                { claim: keyOf("cl_hub"), party: "Kestria's military" },
                { claim: keyOf("cl_civilian"), party: "Veloria" },
              ],
            },
          ],
        },
      ],
    });
    const unlinked = checkWrite(withDispute(), {
      ...ctx,
      rivals: rivalPairs(ctx.view),
    });
    expect(unlinked.ok ? [] : unlinked.errors.join(" ")).toContain(
      "not linked as a rival of another side"
    );
    const linked = checkWrite(withDispute(), {
      ...ctx,
      rivals: rivalPairs(ctx.view, [
        { claimId: "cl_civilian", otherId: "cl_hub", kind: "contradicts" },
      ]),
    });
    expect(linked.ok ? [] : linked.errors).toEqual([]);
    const refined = checkWrite(withDispute(), {
      ...ctx,
      rivals: rivalPairs(ctx.view, [
        { claimId: "cl_civilian", otherId: "cl_hub", kind: "refines" },
      ]),
    });
    expect(refined.ok).toBe(false);
  });

  it("refuses a placeholder for a title or a sentence", () => {
    const draft = goodDraft();
    draft.title = "test";
    const refused = checkWrite(draft, writeContext());
    expect(refused.ok ? [] : refused.errors).toEqual([
      expect.stringMatching(/^title: "test" is a placeholder/u),
    ]);
    const kept = goodDraft();
    kept.title = "Test of North Korean missile draws UN rebuke";
    expect(checkWrite(kept, writeContext()).ok).toBe(true);
  });

  it("renames a ledger topic when the editor gives a new name and why, and only then", () => {
    const draft = goodDraft();
    draft.topics = [
      {
        topic: "tp1",
        rename: "The Veloria–Kestria border war",
        rename_why: "Names the conflict, not one side's term",
      },
    ];
    const renamed = checkWrite(draft, writeContext());
    expect(renamed.ok ? renamed.result.topicRenames : renamed.errors).toEqual([
      {
        id: writeContext().view.topics[0]?.id,
        name: "The Veloria–Kestria border war",
        why: "Names the conflict, not one side's term",
      },
    ]);
    const unexplained = goodDraft();
    unexplained.topics = [{ topic: "tp1", rename: "The border war" }];
    const refused = checkWrite(unexplained, writeContext());
    expect(refused.ok ? [] : refused.errors).toEqual([
      expect.stringMatching(/rename_why/u),
    ]);
    const fresh = goodDraft();
    fresh.topics = [
      { name: "Aram port", rename: "Aram harbour", rename_why: "x" },
    ];
    const notLedger = checkWrite(fresh, writeContext());
    expect(notLedger.ok ? [] : notLedger.errors).toEqual([
      expect.stringMatching(/only a ledger topic/u),
    ]);
  });

  it("builds the edition with ledger IDs, links marked once per section, and a coverage block", () => {
    const verdict = checkWrite(goodDraft(), writeContext());
    expect(verdict.ok ? [] : verdict.errors).toEqual([]);
    if (!verdict.ok) {
      return;
    }
    const { edition, topics } = verdict.result;
    expect(edition.standfirst[0]).toEqual({
      text: "Two workers were killed when Kestrian forces struck a fuel depot near [Aram](ent_aram), [Veloria's defence ministry](ent_mod) says.",
      cites: ["cl_struck", "cl_toll"],
      check: { status: "confirmed" },
    });
    const facts = edition.blocks.find((b) => b.kind === "facts");
    expect(
      facts?.kind === "facts" && facts.sentences.map((s) => s.text)
    ).toEqual([
      "Kestrian forces struck a fuel depot near [Aram](ent_aram), [Veloria's defence ministry](ent_mod) says.",
      "The ministry says two workers were killed near Aram.",
      "Veloria's parliament postponed its vote on emergency powers.",
    ]);
    expect(edition.blocks.at(-1)).toEqual({ kind: "sources" });
    expect(edition.eventHeadlines).toEqual({
      ev_strike: "Kestrian strike near Aram kills two, Veloria says",
    });
    expect(topics).toEqual([
      { id: "tp_war" },
      { name: "Aram port", slug: "aram-port" },
    ]);
    expect(verdict.notes.join(" ")).toContain(
      "dropped the repeated link to en1"
    );
  });

  it("refuses an outlet's own reporting as a party's quote", () => {
    const ctx = writeContext();
    const keyOf = (id: string) => ctx.keys.key.get(id) ?? id;
    const draft = goodDraft();
    draft.blocks = [
      ...draft.blocks,
      {
        kind: "quotes",
        caption: "What was said",
        assertions: [keyOf("as_6")],
      },
    ];
    const verdict = checkWrite(draft, ctx);
    expect(verdict.ok).toBe(false);
    expect(verdict.ok ? "" : verdict.errors.join("\n")).toContain(
      `${keyOf("as_6")} is Reuters's own reporting, not a party's words`
    );
  });

  it("refuses a sentence that quotes its party only by a term", () => {
    const ctx = writeContext();
    const keyOf = (id: string) => ctx.keys.key.get(id) ?? id;
    const said = ctx.view.assertions.find((a) => a.id === "as_5");
    if (!said) {
      throw new Error("expected the fixture's as_5");
    }
    said.text =
      "Kestria's military described the strike reports as a “smear campaign” on Tuesday.";
    const draft = goodDraft();
    draft.blocks = [
      ...draft.blocks,
      {
        kind: "quotes",
        caption: "What Kestria said",
        assertions: [keyOf("as_5")],
      },
    ];
    const verdict = checkWrite(draft, ctx);
    expect(verdict.ok ? "" : verdict.errors.join("\n")).toContain(
      `${keyOf("as_5")} quotes its speaker only by a term ("smear campaign")`
    );
  });

  it("refuses a claim given twice as a figure: it carries one number", () => {
    const draft = goodDraft();
    draft.blocks = [
      {
        kind: "key_figures",
        caption: "The toll",
        items: [
          { claim: "cl5", label: "Workers killed" },
          { claim: "cl5", label: "Workers wounded" },
        ],
      },
      ...draft.blocks.filter((b) => b.kind !== "key_figures"),
    ];
    const verdict = checkWrite(draft, writeContext());
    expect(verdict.ok).toBe(false);
    expect(verdict.ok ? "" : verdict.errors.join("\n")).toContain(
      "cl5 is already a figure in this block; a claim carries one number, so give it once"
    );
  });

  it("says exactly what fails: budgets, banned words, links, figures, places and headlines", () => {
    const draft = goodDraft();
    draft.title =
      "Kestria's strike near the port of Aram killed two workers, Reuters reports, citing Veloria";
    draft.standfirst[1] = {
      text: "Kestria reportedly hit 'a military logistics hub'.",
      cites: ["cl2"],
      links: [{ text: "Kestrian army", ref: "en2" }],
    };
    draft.blocks = [
      {
        kind: "key_figures",
        caption: "The toll",
        items: [{ claim: "cl3", label: "Strikes" }],
      },
      {
        kind: "map",
        caption: "Where",
        places: [{ entity: "en2", label: "Kestria", events: [] }],
      },
      {
        kind: "facts",
        title: "What happened",
        sentences: [{ text: "It happened on 2026-03-02.", cites: ["cl3"] }],
      },
      { kind: "timeline", caption: "How it unfolded", events: ["ev1"] },
    ];
    draft.headlines = [];
    const verdict = checkWrite(draft, writeContext());
    expect(verdict.ok).toBe(false);
    const errors = verdict.ok ? "" : verdict.errors.join("\n");
    expect(errors).toContain(
      "the title (a story card's two lines of title) runs to 90 characters; at most 70 fit"
    );
    expect(errors).toContain("title: it names Reuters reporting");
    expect(errors).toContain('"reportedly"');
    expect(errors).toContain('"Kestrian army" is not in the sentence');
    expect(errors).toContain("cl3 carry no figure; claims that do: cl5");
    expect(errors).toContain("en2 has no coordinates");
    expect(errors).toContain('"2026-03-02"');
  });

  it("leaves an event with a long filed headline out of the timeline, not the edition", () => {
    const ctx = writeContext();
    const long = ctx.view.events.find((e) => e.headline.length > 60);
    const short = ctx.view.events.find((e) => e.headline.length <= 60);
    expect(long && short).toBeTruthy();
    if (!(long && short)) {
      return;
    }
    const keyOf = (id: string) => ctx.keys.key.get(id) ?? id;
    const draft = goodDraft();
    draft.blocks = [
      ...draft.blocks.filter((b) => b.kind !== "timeline"),
      {
        kind: "timeline",
        caption: "How it unfolded",
        events: [keyOf(long.id), keyOf(short.id)],
      },
    ];
    draft.headlines = [];
    const verdict = checkWrite(draft, ctx);
    expect(verdict.ok).toBe(true);
    if (!verdict.ok) {
      return;
    }
    const timeline = verdict.result.edition.blocks.find(
      (b) => b.kind === "timeline"
    );
    expect(timeline?.kind === "timeline" && timeline.eventIds).toEqual([
      short.id,
    ]);
    expect(verdict.notes.join("\n")).toContain(
      `left ${keyOf(long.id)} out of the timeline`
    );
  });
});

const postponementFix = (text: string) => ({
  verdict: "fix" as const,
  fixes: [
    {
      sentence: "p4",
      sentences: [{ text, cites: ["cl6"] }],
      reason: "Attribute the postponement.",
    },
  ],
});

/** A self-check fix giving one sentence two parties' accounts. */
const accountsFix = (sentence: string, text: string) => ({
  verdict: "fix" as const,
  fixes: [
    {
      sentence,
      sentences: [{ text, cites: ["cl2", "cl3"] }],
      reason: "Attribute the accounts.",
    },
  ],
});

describe("hedging", () => {
  it("refuses a passive that hides who says it", () => {
    const draft = goodDraft();
    draft.blocks = [
      {
        kind: "facts",
        title: "What happened",
        sentences: [
          {
            text: "The depot is believed to have held fuel for the army.",
            cites: ["cl3"],
          },
        ],
      },
    ];
    const verdict = checkWrite(draft, writeContext());
    expect(verdict.ok ? "" : verdict.errors.join(" ")).toContain(
      '"is believed to" — a passive hedge hides who says it'
    );
  });
});

describe("self-check", () => {
  it("splits a sentence and records the reason and the earlier wording", () => {
    const ctx = writeContext();
    const draft = goodDraft();
    // p3 is the facts block's first sentence; split it in two.
    const revised = reviseDraft(draft, {
      verdict: "fix",
      fixes: [
        {
          sentence: "p3",
          sentences: [
            {
              text: "Kestrian forces struck a fuel depot near Aram.",
              cites: ["cl3"],
            },
            {
              text: "Veloria's defence ministry says the depot was struck.",
              cites: ["cl3"],
            },
          ],
          reason: "Split the strike from who reports it.",
        },
      ],
    });
    expect(revised.ok).toBe(true);
    if (!revised.ok) {
      return;
    }
    const checked = checkWrite(revised.draft, ctx);
    expect(checked.ok ? [] : checked.errors).toEqual([]);
    if (!checked.ok) {
      return;
    }
    const { edition } = withRevisions(checked.result, revised.revisions);
    const facts = edition.blocks.find((b) => b.kind === "facts");
    const sentences = facts?.kind === "facts" ? facts.sentences : [];
    expect(sentences).toHaveLength(4);
    const before =
      draft.blocks[1]?.kind === "facts"
        ? draft.blocks[1].sentences[0]?.text
        : "";
    for (const s of sentences.slice(0, 2)) {
      expect(s.check).toEqual({
        status: "revised",
        reason: "Split the strike from who reports it.",
        before,
      });
    }
    expect(sentences[2]?.check).toEqual({ status: "confirmed" });
    expect(
      edition.standfirst.every((s) => s.check.status === "confirmed")
    ).toBe(true);
  });

  it("refuses a fix that names an outlet for its own undisputed report", () => {
    const view = storyView();
    const ctx = {
      view,
      keys: keyStory(view),
      labels: new Map<string, TrustLabel>([["cl_postponed", "corroborated"]]),
    };
    expect(
      faultsInFixes(
        postponementFix(
          "Reuters says Veloria's parliament postponed its vote."
        ),
        goodDraft(),
        ctx
      ).join(" ")
    ).toContain(
      "your fix to p4 (its sentence 1) names Reuters for its own report of cl6"
    );
    expect(
      faultsInFixes(
        postponementFix("Veloria's parliament postponed its vote."),
        goodDraft(),
        ctx
      )
    ).toEqual([]);
  });

  it("refuses a fix that makes the analysis a list of what parties say", () => {
    const view = storyView();
    const ctx = { view, keys: keyStory(view), labels: new Map() };
    const draft: WriteSubmission = {
      ...goodDraft(),
      blocks: [
        ...goodDraft().blocks,
        {
          kind: "analysis",
          sentences: [
            {
              text: "Calling the depot a logistics hub lets Kestria present the strike as lawful, which limits the pressure it faces abroad.",
              cites: ["cl2"],
            },
          ],
        },
      ],
    };
    const listed =
      "Kestria's military says the site was a hub, and Veloria's defence ministry says the depot was struck.";
    expect(
      faultsInFixes(accountsFix("p6", listed), draft, ctx).join(" ")
    ).toContain("your fix to p6 makes the analysis a list of what parties say");
    expect(
      faultsInFixes(
        accountsFix(
          "p6",
          "If, as Kestria's military says, the site was a hub, Kestria can present the strike as lawful and limit the pressure it faces abroad."
        ),
        draft,
        ctx
      ).join(" ")
    ).not.toContain("list of what parties say");
    // A facts sentence may give two accounts.
    expect(
      faultsInFixes(accountsFix("p3", listed), draft, ctx).join(" ")
    ).not.toContain("list of what parties say");
  });

  it("keeps reasons short enough to show", () => {
    const revised = reviseDraft(goodDraft(), {
      verdict: "fix",
      fixes: [
        {
          sentence: "p2",
          sentences: [
            { text: "Kestria's military says it hit a hub.", cites: ["cl2"] },
          ],
          reason:
            "This reason goes on for far too many words to fit in the peek footer",
        },
      ],
    });
    expect(revised.ok).toBe(false);
  });
});

describe("a judge part", () => {
  it("reads an omitted judgements list as empty, as the first part sends it", () => {
    expect(
      judgePartSchema.parse({
        relinks: [
          { claim: "cl2", kind: "same_as", other: "cl1", why: "The same toll" },
        ],
      }).judgements
    ).toEqual([]);
  });
});

describe("a sentence of mixed standing in a full section", () => {
  // Told to split a two-sentence standfirst, the editor was refused for a third (9 Dec).
  it("is told to cite less, where a section with room is told it may split", () => {
    const view = storyView();
    const ctx = { view, keys: keyStory(view) };
    const labels = new Map<string, TrustLabel>([
      ["cl_toll", "unverified"],
      ["cl_postponed", "corroborated"],
    ]);
    const draft = goodDraft();
    draft.standfirst = [
      {
        text: "Parliament refused to vote as the strike killed two workers.",
        cites: ["cl6", "cl5"],
      },
      {
        text: "Reuters says the site was a military logistics hub.",
        cites: ["cl2"],
      },
    ];
    const full = noticeWrite(draft, { ...ctx, labels }).notices.join("\n");
    expect(full).toContain(
      "its section holds no more sentences, so cite only what it says"
    );
    draft.standfirst = draft.standfirst.slice(0, 1);
    const roomy = noticeWrite(draft, { ...ctx, labels }).notices.join("\n");
    expect(roomy).toContain("so split it or cite only what it says");
  });
});

describe("notices", () => {
  it("notices mixed standings, a party's claim told as fact, a stronger verb and an outlet named", () => {
    const view = storyView();
    const ctx = { view, keys: keyStory(view) };
    const labels = new Map<string, TrustLabel>([
      ["cl_struck", "unverified"],
      ["cl_toll", "unverified"],
      ["cl_hub", "unverified"],
      ["cl_civilian", "contested"],
      ["cl_postponed", "corroborated"],
      ["cl_struck2", "unverified"],
    ]);
    const draft = goodDraft();
    draft.blocks = [
      {
        kind: "facts",
        title: "What happened",
        sentences: [
          {
            text: "Parliament refused to vote as the strike killed two workers.",
            cites: ["cl6", "cl5"],
          },
          {
            text: "Reuters says the site was a military logistics hub.",
            cites: ["cl2"],
          },
        ],
      },
    ];
    const { notices } = noticeWrite(draft, { ...ctx, labels });
    const text = notices.join("\n");
    expect(text).toContain(
      "p3 joins claims of different standing (cl6 established; cl5 not yet corroborated)"
    );
    expect(text).toContain(
      "p3 tells cl5 as fact, but only the Velorian defence ministry asserts it"
    );
    expect(text).toContain('p3 says "refused", but no claim it cites says so');
    expect(text).toContain(
      "p4 names Reuters, but the claims it cites are not its own reporting"
    );
    expect(text).not.toContain("background only");
  });

  it("notices a side's count of its enemy's losses told as fact, however the reader filed it", () => {
    const fixture = storyView();
    const toll = keyStory(fixture).id.get("cl5") ?? "";
    const filedOwnWord = (judged: JudgedDimensions | null) => {
      const view = {
        ...fixture,
        claims: fixture.claims.map((c) =>
          c.id === toll ? { ...c, selfAttested: true, judged } : c
        ),
      };
      return {
        view,
        keys: keyStory(view),
        labels: new Map<string, TrustLabel>([[toll, "doubtful"]]),
      };
    };
    const draft = goodDraft();
    draft.blocks = [
      {
        kind: "facts",
        title: "What happened",
        sentences: [{ text: "The strike killed two workers.", cites: ["cl5"] }],
      },
    ];
    const told =
      "tells cl5 as fact, but only the Velorian defence ministry asserts it";
    const enemyCount: JudgedDimensions = {
      self_attested: false,
      independent_corroboration: "none",
      evidence_proximity: "official",
      incentive_alignment: "self_serving",
      contestation: "none",
      specificity: "high",
      plausibility: "medium",
      contradicted_against_interest: false,
      enemy_losses: true,
    };
    // Filed as the party's own word, and not judged a count of enemy losses: no notice.
    expect(
      noticeWrite(draft, filedOwnWord(null)).notices.join("\n")
    ).not.toContain(told);
    // Its stored judgement, or this edit's, says it is one: name who says it (trust rules 6).
    expect(
      noticeWrite(draft, filedOwnWord(enemyCount)).notices.join("\n")
    ).toContain(told);
    expect(
      noticeWrite(draft, {
        ...filedOwnWord(null),
        judged: new Map([[toll, enemyCount]]),
      }).notices.join("\n")
    ).toContain(told);
  });

  it("notices an outlet's own judgement told as fact, and a sentence repeated in its section", () => {
    const fixture = storyView();
    const view = {
      ...fixture,
      claims: fixture.claims.map((c) =>
        c.id === "cl_postponed" ? { ...c, modality: "evaluation" as const } : c
      ),
    };
    const draft = goodDraft();
    draft.blocks = [
      {
        kind: "facts",
        title: "What happened",
        sentences: [
          { text: "The vote was a mistake.", cites: ["cl6"] },
          { text: "Postponing the vote was wrong.", cites: ["cl6"] },
        ],
      },
    ];
    const text = noticeWrite(draft, {
      view,
      keys: keyStory(view),
      labels: new Map(),
    }).notices.join("\n");
    expect(text).toContain("own evaluation, as fact: name the outlet");
    expect(text).toContain(
      "p4 cites the same claims as p3 in the same section"
    );
  });

  it("notices a sentence that repeats another word for word, across sections", () => {
    const view = storyView();
    const draft = goodDraft();
    const [first] = draft.standfirst;
    draft.blocks = [
      {
        kind: "facts",
        title: "What happened",
        sentences: first ? [{ ...first }] : [],
      },
    ];
    const text = noticeWrite(draft, {
      view,
      keys: keyStory(view),
      labels: new Map(),
    }).notices.join("\n");
    expect(text).toContain("p3 repeats p1 word for word");
  });

  it("notices one attribution three times in a section, and a sentence on what a report doesn't say", () => {
    const view = storyView();
    const draft = goodDraft();
    draft.blocks = [
      {
        kind: "facts",
        title: "What happened",
        sentences: [
          { text: "The Saudi account says the leaders met.", cites: ["cl6"] },
          {
            text: "The Saudi account says they reviewed ties.",
            cites: ["cl6"],
          },
          {
            text: "The two sides discussed trade, the Saudi account says.",
            cites: ["cl6"],
          },
          {
            text: "The ministry gave no details on casualties.",
            cites: ["cl6"],
          },
        ],
      },
    ];
    const text = noticeWrite(draft, {
      view,
      keys: keyStory(view),
      labels: new Map(),
    }).notices.join("\n");
    expect(text).toContain(
      'p3, p4, p5 all carry "the saudi account says": name the party in full once'
    );
    expect(text).toContain("p6 says what a report doesn't say");
  });

  it("refuses a hedge word", () => {
    const draft = goodDraft();
    const [first] = draft.standfirst;
    if (first) {
      first.text = "The strikes apparently slowed the vote.";
    }
    const result = checkWrite(draft, writeContext());
    expect(result.ok ? [] : result.errors.join(" ")).toContain("hedging");
  });

  it("notices a first facts block that opens with background", () => {
    const fixture = storyView();
    const view = {
      ...fixture,
      events: fixture.events.map((e) =>
        e.id === "ev_strike" ? { ...e, background: true } : e
      ),
    };
    const draft = goodDraft();
    draft.blocks = [
      {
        kind: "facts",
        title: "What happened",
        sentences: [
          {
            text: "The site was a military logistics hub, Kestria's military says.",
            cites: ["cl2"],
          },
        ],
      },
    ];
    const { notices } = noticeWrite(draft, {
      view,
      keys: keyStory(view),
      labels: new Map(),
    });
    expect(notices.join("\n")).toContain(
      "p3 opens the first facts block with background only"
    );
  });
});

// The go-live trial's failure (writing.md §5): a fix put another figure in p3's place, and p4's
// "That" pointed at it.
const referringDraft = (): WriteSubmission => {
  const d = goodDraft();
  const [, facts] = d.blocks;
  if (facts?.kind !== "facts") {
    throw new Error("expected the fixture's second block to be facts");
  }
  facts.sentences = [
    {
      text: "Russia lost 68,104 soldiers in November, the General Staff says.",
      cites: ["cl3"],
    },
    {
      text: "That is 25% more than the previous record, set in October.",
      cites: ["cl5"],
    },
  ];
  return d;
};
const referringFix = (
  sentence: string,
  cites: string[],
  text = "Russian forces lost 1,853 soldiers over the past day."
) => ({
  sentence,
  sentences: cites.length > 0 ? [{ text, cites }] : [],
  reason: "Lead with the newest development.",
});

describe("a fix and the sentence after it", () => {
  it("refuses one that changes what a sentence reports and leaves the next referring back", () => {
    const faults = danglingReferences(
      { verdict: "fix", fixes: [referringFix("p3", ["cl6"])] },
      referringDraft()
    );
    expect(faults.join(" ")).toContain(
      'p4 ("That is 25% more than the …") refers back to it'
    );
    expect(
      danglingReferences(
        { verdict: "fix", fixes: [referringFix("p3", [])] },
        referringDraft()
      )
    ).toHaveLength(1);
  });

  it("passes a reworded sentence on the same claims, or both sentences fixed together", () => {
    expect(
      danglingReferences(
        {
          verdict: "fix",
          fixes: [
            referringFix(
              "p3",
              ["cl3"],
              "Russia lost 68,104 soldiers in November, Ukraine's General Staff says."
            ),
          ],
        },
        referringDraft()
      )
    ).toEqual([]);
    expect(
      danglingReferences(
        {
          verdict: "fix",
          fixes: [
            referringFix("p3", ["cl6"]),
            referringFix(
              "p4",
              ["cl3", "cl5"],
              "November's 68,104 was 25% more than October's record."
            ),
          ],
        },
        referringDraft()
      )
    ).toEqual([]);
  });
});

describe("a word limit's error", () => {
  // The story editor sent one 78-word summary twice against 77, told only the total (9 Dec).
  it("says how many words to cut and how long each sentence runs", () => {
    const draft = goodDraft();
    const long = Array.from({ length: 40 }, () => "word").join(" ");
    draft.standfirst = [
      { ...draft.standfirst[0], text: `${long}.` },
      { ...draft.standfirst[1], text: `${long}.` },
    ];
    const { errors } = checkWrite(draft, writeContext());
    expect(errors).toContain(
      "standfirst: 80 words in all; at most about 66, so cut at least 14 (its sentences run to 40, 40)"
    );
  });
});

describe("a sentence written with its links inline", () => {
  // On 8 Dec the story editor wrote 152 links as "[Aram](en1)" and lost 85 writes to the refusal.
  it("is the plain sentence with those links", () => {
    const draft = goodDraft();
    draft.standfirst[0] = {
      text: "Two workers were killed when Kestrian forces struck a fuel depot near [Aram](en1), [Veloria's defence ministry](en3) says.",
      cites: ["cl3", "cl5"],
    };
    const inline = checkWrite(draft, writeContext());
    const plain = checkWrite(goodDraft(), writeContext());
    if (!(inline.ok && plain.ok)) {
      throw new Error("expected both drafts to pass the write check");
    }
    expect(inline.result.edition.standfirst[0]?.text).toBe(
      plain.result.edition.standfirst[0]?.text
    );
  });

  it("is still refused when the link is not to a key", () => {
    const draft = goodDraft();
    draft.standfirst[0] = {
      ...draft.standfirst[0],
      text: "Two workers were killed near [Aram](https://example.com), Veloria's defence ministry says.",
    };
    expect(checkWrite(draft, writeContext()).errors.join(" ")).toContain(
      "write plain text and give names to link in links"
    );
  });
});

// A view judged contested by rival views under rules-6, as prod stored it on 9 Dec 2026.
const storedView = (id: string, judgedKey: string | null) => ({
  modality: "evaluation" as const,
  label: "contested" as const,
  judged: { ...judgement("cl3", { contestation: "high" }) },
  judgedWhy: { rationale: `Rival views of ${id}`, incentives: [] },
  judgedKey,
});

const tollEvidence = () => evidenceByClaim(storyView()).get("cl_toll") ?? [];

describe("a view is the speaker's own (rules-7)", () => {
  it("is not disputed by rival views, only by a claim that cannot stand beside it", () => {
    // 9 Dec 2026: Risch's "safe, transparent" read Disputed because Menton doubted the deal.
    const judged = { ...judgement("cl3", { contestation: "high" }) };
    const rivalViews = labelOf(judged, tollEvidence(), {
      modality: "evaluation",
      rivals: [{ kind: "competes" }],
    });
    expect(rivalViews.dimensions.self_attested).toBe(true);
    expect(rivalViews.dimensions.contestation).toBe("minor");
    expect(rivalViews.label).toBe("unverified");
    const denied = labelOf(judged, tollEvidence(), {
      modality: "evaluation",
      rivals: [{ kind: "contradicts" }],
    });
    expect(denied.label).toBe("contested");
  });

  it("leaves a claim about the world disputed by its rivals", () => {
    const { label } = labelOf(
      { ...judgement("cl3", { contestation: "high" }) },
      tollEvidence(),
      { modality: "fact", rivals: [{ kind: "competes" }] }
    );
    expect(label).toBe("contested");
  });

  it("derives a standing judgement again at the next edit, keeping its reasons", () => {
    const view = storyView();
    const byClaim = evidenceByClaim(view);
    view.claims = view.claims.map((c) => {
      if (c.id === "cl_hub") {
        const key = evidenceKey(
          { ...c, modality: "evaluation" },
          byClaim.get(c.id) ?? [],
          c.rivals
        );
        return { ...c, ...storedView(c.id, key) };
      }
      // Evidence changed since its judgement: the judge sees it again, code does not.
      return c.id === "cl_struck"
        ? { ...c, ...storedView(c.id, "rules-6:stale") }
        : c;
    });
    const settled = settleJudgements(view, {
      judgements: [],
      relinks: [],
      merges: [],
      moves: [],
    });
    expect(settled.labels.get("cl_hub")).toBe("unverified");
    expect(settled.labels.get("cl_struck")).toBe("contested");
    expect(settled.assessments).toEqual([
      expect.objectContaining({
        claimId: "cl_hub",
        label: "unverified",
        rationale: "Rival views of cl_hub",
      }),
    ]);
  });
});
