// An identity audit of a whole ledger by the tier-1 model: the errors filing compounds, which no
// single document shows. Duplicate events, stories, entities and claims; one record holding two
// different things; a claim on the wrong event or an event in the wrong story; an entity of the
// wrong type or Wikidata item. It reads a local D1 (a seeded trial ledger) and is the first form
// of the auditor's identity checks.
//
// usage: tsx scripts/audit-ledger.ts --db <persist dir> [--out <file.json>]
import { writeFileSync } from "node:fs";

import type { Usage } from "@world-ledger/agent/model";
import { trialModel } from "@world-ledger/agent/scripts/trial-kit";
import { runSession } from "@world-ledger/agent/session";
import type { AgentSpec } from "@world-ledger/agent/session";
import { submitTool } from "@world-ledger/agent/tools";
import type { Database } from "@world-ledger/db";
import { localD1 } from "@world-ledger/db/local";
import { sql } from "drizzle-orm";
import { z } from "zod";

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
};

interface StoryRow {
  id: string;
  title: string;
}
interface EventRow {
  id: string;
  storyId: string;
  headline: string;
  type: string;
  start: number;
  precision: string;
  place: string | null;
  background: number;
  scheduled: number;
}
interface ClaimRow {
  id: string;
  eventId: string;
  proposition: string;
  modality: string;
  central: number;
}
interface AssertionRow {
  claimId: string;
  actor: string;
  stance: string;
  source: string;
}
interface EntityRow {
  id: string;
  name: string;
  type: string;
  qid: string | null;
  description: string | null;
  aliases: string | null;
  events: number;
}

const DIGITS: Record<string, number> = { year: 4, month: 7 };
const time = (start: number, precision: string) =>
  new Date(start).toISOString().slice(0, DIGITS[precision] ?? 10);

/** The whole ledger as the auditor reads it: stories, their events and claims, then entities. */
export const renderLedger = async (db: Database): Promise<string> => {
  const [stories, events, claims, assertions, entities] = await Promise.all([
    db.all<StoryRow>(
      sql`select id, title from story where merged_into is null order by created_at`
    ),
    db.all<EventRow>(sql`
      select id, story_id as storyId, headline, type, time_start as start,
        time_precision as precision, place_label as place, background, scheduled
      from event where merged_into is null order by time_start`),
    db.all<ClaimRow>(sql`
      select id, event_id as eventId, proposition, modality, central
      from claim where merged_into is null order by central desc, created_at`),
    db.all<AssertionRow>(sql`
      select a.claim_id as claimId, a.actor_label as actor, a.stance, s.name as source
      from assertion a join source s on s.id = a.source_id`),
    db.all<EntityRow>(sql`
      select x.id, x.name, x.type, x.qid, x.description,
        (select group_concat(alias, ' | ') from entity_alias a where a.entity_id = x.id) as aliases,
        (select count(*) from event_entity ee where ee.entity_id = x.id) as events
      from entity x where x.merged_into is null order by x.name`),
  ]);
  const byClaim = Map.groupBy(assertions, (a) => a.claimId);
  const byEvent = Map.groupBy(claims, (c) => c.eventId);
  const byStory = Map.groupBy(events, (e) => e.storyId);
  const lines: string[] = [];
  for (const story of stories) {
    lines.push(`Story ${story.id} "${story.title}"`);
    for (const e of byStory.get(story.id) ?? []) {
      const flags = [
        e.type,
        e.background ? "background" : null,
        e.scheduled ? "scheduled" : null,
      ].filter(Boolean);
      lines.push(
        `  ${e.id} "${e.headline}" — ${time(e.start, e.precision)} ${e.precision}${e.place ? ` · ${e.place}` : ""} · ${flags.join(", ")}`
      );
      for (const c of byEvent.get(e.id) ?? []) {
        const who = (byClaim.get(c.id) ?? [])
          .map(
            (a) =>
              `${a.source}: ${a.actor}${a.stance === "asserts" ? "" : ` (${a.stance})`}`
          )
          .join("; ");
        lines.push(
          `    ${c.id} [${c.modality}${c.central ? ", central" : ""}] ${c.proposition} — ${who}`
        );
      }
    }
  }
  lines.push("", "Entities:");
  for (const x of entities) {
    lines.push(
      `  ${x.id} ${x.name} [${x.type}]${x.qid ? ` ${x.qid}` : ""}${x.description ? ` — ${x.description}` : ""}${x.aliases ? `; aliases: ${x.aliases}` : ""}; in ${x.events} events`
    );
  }
  return lines.join("\n");
};

const kinds = ["story", "event", "claim", "entity"] as const;

const auditSchema = z.object({
  duplicates: z
    .array(
      z.object({
        kind: z.enum(kinds),
        ids: z.array(z.string()).min(2),
        note: z.string().describe("At most 25 words: why they are one thing"),
      })
    )
    .describe("Records that are one real-world thing filed twice or more"),
  merged: z
    .array(
      z.object({
        kind: z.enum(kinds),
        id: z.string(),
        note: z
          .string()
          .describe("At most 25 words: the different things it holds"),
      })
    )
    .describe("One record holding two or more different things"),
  misfiled: z
    .array(
      z.object({
        kind: z.enum(["claim", "event"]),
        id: z.string(),
        should: z
          .string()
          .describe(
            "The event or story it belongs in (an ID), or 'new' when none fits"
          ),
        note: z.string().describe("At most 25 words"),
      })
    )
    .describe(
      "A claim on an event it isn't about, or an event in a story it doesn't belong to"
    ),
  entities: z
    .array(
      z.object({
        id: z.string(),
        note: z
          .string()
          .describe(
            "At most 25 words: wrong type, wrong Wikidata item, or a name that isn't the thing"
          ),
      })
    )
    .describe("Entities recorded wrongly"),
  summary: z
    .string()
    .describe(
      "At most 80 words: how sound the ledger's identity is, and the commonest error"
    ),
});
export type Audit = z.infer<typeof auditSchema>;

const SYSTEM = `You audit the identity of a news ledger built automatically from many reports. Each report was read and filed on its own: its happenings attached to existing events or opened new ones, its events joined stories, its entities matched existing records or were added. Mistakes there compound, because later reports attach to what earlier ones made.

Find, strictly and concretely:
1. Duplicates: two or more events that are the same happening (same act, same day, same place), stories that follow the same news, entities that are the same real-world thing, claims on one event that state the same proposition.
2. Wrong merges: one event whose claims describe two different happenings (different days, places or acts), one entity standing for two things.
3. Misfiling: a claim on an event it isn't about; an event in a story it doesn't belong to.
4. Entity errors: a wrong type (a city recorded as a government), a Wikidata ID that is a different thing, a name that doesn't fit the entity.

Different reports of one happening on one event, with different claims or rival figures, are correct, not duplicates. Background events from earlier dates are correct when they are their own events. Judge identity only, not whether claims are true. Report nothing you are unsure of. Submit with submit_audit.`;

interface AuditContext {
  ledger: string;
}

const auditSpec: AgentSpec<AuditContext> = {
  agent: "auditor",
  system: SYSTEM,
  opening: (ctx) => Promise.resolve(`<ledger>\n${ctx.ledger}\n</ledger>`),
  maxTurns: 4,
  maxRejections: 2,
  phases: [
    {
      name: "audit",
      tier: "audit",
      enter: () =>
        Promise.resolve(
          "Audit the ledger's identity as instructed, then call submit_audit. Every ID you give must appear in the ledger."
        ),
      submit: submitTool({
        name: "submit_audit",
        description: "Submit the identity audit.",
        schema: auditSchema,
        check: (input, ctx: AuditContext) => {
          const ids = [
            ...input.duplicates.flatMap((d) => d.ids),
            ...input.merged.map((m) => m.id),
            ...input.misfiled.map((m) => m.id),
            ...input.entities.map((e) => e.id),
          ];
          const unknown = ids.filter((id) => !ctx.ledger.includes(id));
          return Promise.resolve(
            unknown.length > 0
              ? {
                  ok: false,
                  errors: [`not in the ledger: ${unknown.join(", ")}`],
                }
              : { ok: true, result: input }
          );
        },
      }),
    },
  ],
};

export const auditLedger = async (
  db: Database
): Promise<{ audit: Audit | null; usage: Usage; ledger: string }> => {
  const ledger = await renderLedger(db);
  const state = await runSession(auditSpec, { ledger }, trialModel());
  return {
    audit: (state.results.audit as Audit | undefined) ?? null,
    usage: state.usage,
    ledger,
  };
};

const main = async () => {
  const dir = flag("db");
  if (!dir) {
    throw new Error("usage: --db <persist dir> [--out <file.json>]");
  }
  const local = await localD1(dir);
  const { audit, usage, ledger } = await auditLedger(local.db);
  await local.dispose();
  console.log(
    `ledger: ${ledger.length} chars ≈ ${Math.round(ledger.length / 4)} tokens; audit (Opus) $${usage.costUsd.toFixed(4)}`
  );
  console.log(JSON.stringify(audit, null, 1));
  const out = flag("out");
  if (out) {
    writeFileSync(out, `${JSON.stringify({ audit, usage }, null, 1)}\n`);
  }
};

if (flag("db")) {
  await main();
}
