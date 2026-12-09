import type { ResolvedUpkeep } from "@world-ledger/domain/contracts/check-upkeep";
import type {
  ProfileSentence,
  ProfileSubmission,
} from "@world-ledger/domain/contracts/entity-editor";
import { misdescribed } from "@world-ledger/domain/entity-kinds";
import { standingOfLabel } from "@world-ledger/domain/vocabulary";
import type { Standing, TrustLabel } from "@world-ledger/domain/vocabulary";
import { factText } from "@world-ledger/domain/wikidata";
import type { WikidataFact, WikidataItem } from "@world-ledger/domain/wikidata";

import type { WikidataHit } from "../reader/ports";
import { escape } from "../reader/render-text";
import type {
  DossierClaim,
  DossierRelation,
  EntityDossier,
  EntityRef,
} from "./ports";
import { REVIEW_QUESTIONS } from "./prompt";

// How the entity editor's material is laid out for the model: the dossier first (stable for the
// session, so it caches), then each phase's instructions. Source text is escaped, so it cannot open
// or close the prompt's tags.

const STANDING_NAMES: Record<Standing, string> = {
  established: "established",
  one_bloc: "within one bloc",
  disputed: "disputed",
  uncorroborated: "not yet corroborated",
  doubtful: "doubtful",
};

export const standingName = (label: TrustLabel | null): string =>
  label ? STANDING_NAMES[standingOfLabel[label]] : "not yet judged";

const NONE = "  none";

const refLine = (e: EntityRef): string =>
  `${e.id}: ${escape(e.name)} [${e.type}]${e.qid ? ` ${e.qid}` : ""}${e.description ? ` — ${escape(e.description)}` : ""}`;

const LISTED = 3;

const few = (list: string[]): string =>
  list.length > LISTED
    ? `${list.slice(0, LISTED).map(escape).join(", ")} and ${list.length - LISTED} more`
    : list.map(escape).join(", ");

/** Who stands behind a claim: the parties that assert it apart from the outlets that carry it. */
export const voiceText = (c: DossierClaim): string => {
  const carried = `${c.parties.length > 0 ? "carried by" : "reported by"} ${few(c.outlets)}`;
  const said = c.parties.length > 0 ? `asserted by ${few(c.parties)} · ` : "";
  const denied = c.deniers.length > 0 ? ` · denied by ${few(c.deniers)}` : "";
  return `${said}${carried}${denied}`;
};

const TIE_NAMES: Partial<Record<DossierClaim["ties"][number], string>> = {
  asserts: "it asserts this",
  backs_relation: "backs a relation",
};

export const claimLine = (c: DossierClaim): string => {
  const tags = [
    c.central ? "central" : null,
    standingName(c.label),
    c.modality,
    c.time,
    ...c.ties.map((t) => TIE_NAMES[t] ?? null),
  ]
    .filter(Boolean)
    .join(", ");
  return `${c.id} [${tags}] ${escape(c.proposition)} — ${voiceText(c)} · ${c.eventId}`;
};

const dated = (r: { from: string | null; to: string | null }): string => {
  if (r.from && r.to) {
    return `from ${r.from} to ${r.to}`;
  }
  if (r.from) {
    return `since ${r.from}`;
  }
  return r.to ? `until ${r.to}` : "no dates";
};

const relationLines = (
  r: DossierRelation,
  claims: ReadonlyMap<string, DossierClaim>
): string[] => [
  `${r.id}: ${escape(r.subject.name)} (${r.subject.id}) ${r.type} ${escape(r.object.name)} (${r.object.id}) · ${dated(r)} · ${standingName(r.label)}${r.proposed ? ` · proposed type: ${escape(r.proposed)}` : ""}`,
  ...r.backing.map((b) => {
    const claim = claims.get(b.claimId);
    return `  ${b.stance} ${b.claimId}${claim ? ` [${standingName(claim.label)}] ${escape(claim.proposition)} — ${voiceText(claim)}` : ""}`;
  }),
];

export const factLines = (item: WikidataItem): string[] =>
  item.facts.map((f) => `${f.id} ${escape(factText(f))}`);

const hitLine = (h: WikidataHit): string =>
  `${h.qid}: ${escape(h.label)}${h.description ? ` — ${escape(h.description)}` : ""}`;

const profileLines = (dossier: EntityDossier): string[] =>
  dossier.profile
    ? [
        `Current profile (revision ${dossier.revision}):`,
        ...dossier.profile.map(
          (s, i) =>
            `  ${i + 1}. ${escape(s.text)} — cites ${s.cites.join(", ")}`
        ),
      ]
    : ["No profile yet."];

const wikidataSection = (dossier: EntityDossier): string => {
  if (dossier.item) {
    return `<wikidata_facts>
Facts of ${dossier.item.qid} you may cite by their ID:
${factLines(dossier.item).join("\n") || NONE}
</wikidata_facts>`;
  }
  return `<wikidata_matches>
It has no Wikidata ID. Items its name finds:
${dossier.wikidataHits.map(hitLine).join("\n") || NONE}
</wikidata_matches>`;
};

/** Says so when the line names another kind of thing than the entity is (findings.md §10). */
const wrongLine = (entity: EntityDossier["entity"]): string => {
  const kind = misdescribed(entity.type, entity.description);
  return kind ? ` (this names ${kind} and its type is ${entity.type})` : "";
};

/** The opening message: everything the ledger holds about the entity. */
export const renderOpening = (dossier: EntityDossier): string => {
  const { entity } = dossier;
  const claims = new Map(dossier.claims.map((c) => [c.id, c]));
  const others = entity.aliases.filter((a) => a !== entity.name);
  return `<entity>
${entity.id}: ${escape(entity.name)} [${entity.type}]
Current line: ${entity.description ? escape(entity.description) : "none"}${wrongLine(entity)}
Wikidata: ${entity.qid ? `${entity.qid}${entity.wikidataDescription ? `, "${escape(entity.wikidataDescription)}"` : ""}` : "no ID"}
Also known as: ${others.length > 0 ? others.map(escape).join(", ") : "no other names"}
${profileLines(dossier).join("\n")}
</entity>

${wikidataSection(dossier)}

<relations>
${dossier.relations.flatMap((r) => relationLines(r, claims)).join("\n") || NONE}
</relations>

<events>
Its events, newest first${dossier.moreEvents > 0 ? ` (${dossier.events.length} of ${dossier.events.length + dossier.moreEvents}; read_record the entity for more)` : ""}:
${dossier.events.map((e) => `${e.id} ${e.time} · ${e.role} · "${escape(e.headline)}" · story ${e.storyId} "${escape(e.storyTitle)}" · ${e.claims} claims`).join("\n") || NONE}
</events>

<claims>
Claims about it, newest first${dossier.moreClaims > 0 ? ` (${dossier.claims.length} of ${dossier.claims.length + dossier.moreClaims}; read_record an event for all of its claims)` : ""}:
${dossier.claims.map(claimLine).join("\n") || NONE}
</claims>

<entities_shown>
${dossier.named.map(refLine).join("\n") || NONE}
</entities_shown>

<possible_duplicates>
Entities code found that may be the same thing:
${dossier.duplicates.map((d) => `${refLine(d)} · ${escape(d.why)}`).join("\n") || NONE}
</possible_duplicates>`;
};

const nameOf = (dossier: EntityDossier, id: string): string => {
  if (id === dossier.entity.id) {
    return dossier.entity.name;
  }
  return (
    dossier.named.find((e) => e.id === id)?.name ??
    dossier.duplicates.find((e) => e.id === id)?.name ??
    id
  );
};

const backingText = (
  list: { claim: string; stance: string }[],
  claims: ReadonlyMap<string, DossierClaim>,
  verb = ""
): string[] =>
  list.map((b) => {
    const c = claims.get(b.claim);
    return `    ${verb}${b.stance} ${b.claim}${c ? ` [${standingName(c.label)}] ${escape(c.proposition)} — ${voiceText(c)}` : ""}`;
  });

/** What the upkeep changes, beside the evidence for each change. */
export const upkeepLines = (
  upkeep: ResolvedUpkeep,
  dossier: EntityDossier,
  claims: ReadonlyMap<string, DossierClaim>,
  facts: ReadonlyMap<string, WikidataFact>
): string[] => {
  const relations = new Map(dossier.relations.map((r) => [r.id, r]));
  const evidence = (cites: string[]) =>
    cites.map((id) => {
      const fact = facts.get(id);
      const claim = claims.get(id);
      if (fact) {
        return `    dated by ${id}: ${escape(factText(fact))}`;
      }
      return `    dated by ${id}${claim ? `: ${escape(claim.proposition)}` : ""}`;
    });
  const lines: string[] = [];
  for (const u of upkeep.relations) {
    const r = relations.get(u.relation);
    lines.push(
      `${u.relation}: ${r ? `${escape(r.subject.name)} ${r.type} ${escape(r.object.name)}` : ""}${u.from ? ` · from ${u.from}` : ""}${u.to ? ` · to ${u.to}` : ""}`,
      ...evidence(u.datedBy),
      ...backingText(u.add, claims, "add "),
      ...u.drop.map((id) => {
        const c = claims.get(id);
        return `    drop ${id}${c ? ` ${escape(c.proposition)}` : ""}`;
      })
    );
  }
  for (const n of upkeep.newRelations) {
    lines.push(
      `new: ${escape(nameOf(dossier, n.subject))} ${n.type} ${escape(nameOf(dossier, n.object))}${n.from ? ` · from ${n.from}` : ""}${n.to ? ` · to ${n.to}` : ""}${n.reason ? ` · proposed type: ${escape(n.reason)}` : ""}`,
      ...evidence(n.datedBy),
      ...backingText(n.backing, claims)
    );
  }
  if (upkeep.qid) {
    lines.push(`Wikidata ID: ${upkeep.qid}`);
  }
  for (const d of upkeep.duplicates) {
    lines.push(
      `duplicate: ${d.entity} ${escape(nameOf(dossier, d.entity))} — ${escape(d.reason)}`
    );
  }
  for (const m of upkeep.markers) {
    lines.push(`marker on ${m.subject}: ${escape(m.reason)}`);
  }
  return lines.length > 0 ? lines : ["No changes."];
};

/** The second phase's message: the relations as upkeep leaves them, then the writing task. */
export const renderProfilePhase = (
  upkeep: ResolvedUpkeep,
  dossier: EntityDossier,
  claims: ReadonlyMap<string, DossierClaim>,
  facts: ReadonlyMap<string, WikidataFact>,
  newItem: WikidataItem | null,
  instructions: string
): string => `Phase 2 of 3: profile. Your upkeep, accepted by code:

<upkeep>
${upkeepLines(upkeep, dossier, claims, facts).join("\n")}
</upkeep>
${
  newItem
    ? `
<wikidata_facts>
Facts of ${newItem.qid}, the Wikidata ID you gave it, which you may cite:
${factLines(newItem).join("\n") || NONE}
</wikidata_facts>
`
    : ""
}
${instructions}`;

const sentenceLines = (
  s: ProfileSentence,
  i: number,
  claims: ReadonlyMap<string, DossierClaim>,
  facts: ReadonlyMap<string, WikidataFact>
): string[] => [
  `${i + 1}. ${escape(s.text)}`,
  ...s.cites.map((id) => {
    const c = claims.get(id);
    if (c) {
      return `   ${id} [${standingName(c.label)}, ${c.modality}] ${escape(c.proposition)} — ${voiceText(c)}`;
    }
    const f = facts.get(id);
    return f ? `   ${id} [Wikidata] ${escape(factText(f))}` : `   ${id}`;
  }),
];

/** The self-check: each sentence beside the claims it cites, each change beside its evidence. */
export const renderReview = (
  profile: ProfileSubmission,
  upkeep: ResolvedUpkeep,
  dossier: EntityDossier,
  claims: ReadonlyMap<string, DossierClaim>,
  facts: ReadonlyMap<string, WikidataFact>,
  questions: string = REVIEW_QUESTIONS
): string => `Phase 3 of 3: check. Here is what you submitted for ${escape(dossier.entity.name)} (${dossier.entity.id}), accepted by code, beside its evidence. Each claim shows its standing and who asserts it.

<profile>
Description: ${profile.description ? escape(profile.description) : `(kept) ${dossier.entity.description ? escape(dossier.entity.description) : "none"}`}
${profile.profile.flatMap((s, i) => sentenceLines(s, i, claims, facts)).join("\n")}
</profile>

<upkeep>
${upkeepLines(upkeep, dossier, claims, facts).join("\n")}
</upkeep>

${questions}`;
