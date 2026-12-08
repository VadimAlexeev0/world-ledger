import type { ResolvedRead } from "@world-ledger/domain/contracts/check-read";
import type { FileSubmission } from "@world-ledger/domain/contracts/reader";
import { localTime, zoneOf } from "@world-ledger/domain/local-time";
import { numberedText } from "@world-ledger/domain/sentences";
import type { DocumentSentence } from "@world-ledger/domain/sentences";

import type {
  CandidateEvent,
  Candidates,
  ReaderDocument,
  RosterEntity,
} from "./ports";
import { REVIEW_QUESTIONS } from "./prompt";
import { renderEntities, renderLinks } from "./record";
import { escape } from "./render-text";

export { escape } from "./render-text";

// How the reader's material is laid out for the model. Source text is escaped, so it cannot open
// or close the prompt's tags.

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const NONE = "  none";

const rosterLine = (e: RosterEntity) =>
  `${e.id}: ${escape(e.name)} [${e.type}]${e.description ? ` — ${escape(e.description)}` : ""} (named here as ${e.matched.map((n) => `"${escape(n)}"`).join(", ")})`;

/** The publisher's own calendar and clock, which "today" and "on Tuesday" in the text refer to. */
const published = (doc: ReaderDocument): string => {
  const local = localTime(doc.publishedAt, zoneOf(doc.source.country));
  return `${local.weekday} ${local.date} ${local.time} local time (${local.zone}); ${doc.publishedAt.toISOString().slice(0, 16)}Z`;
};

/** The opening message: reference material first, then the document. */
export const renderOpening = (
  doc: ReaderDocument,
  sentences: DocumentSentence[],
  roster: RosterEntity[]
): string => `<roster>
${roster.length > 0 ? roster.map(rosterLine).join("\n") : "(none of the names in this document are in the ledger yet)"}
</roster>

<document>
<source>${escape(doc.source.name)}: ${doc.source.kind.replaceAll("_", " ")}, ${doc.source.country}, bloc ${doc.source.bloc}, origin group ${doc.source.originGroup}</source>
<published>${published(doc)}</published>
<title>${escape(doc.title ?? "")}</title>
<url>${escape(doc.url)}</url>
<text>
${numberedText(sentences)}
</text>
</document>`;

const eventLines = (e: CandidateEvent): string[] => [
  `  ${e.id}: "${escape(e.headline)}" — ${day(e.start)} ${e.precision}${e.place ? ` · ${escape(e.place)}` : ""} · story ${e.storyId} "${escape(e.storyTitle)}" · ${e.why}`,
  ...e.claims.map((c) => {
    const tags = [c.central ? "central" : null, c.label ?? "unjudged", c.time]
      .filter(Boolean)
      .join(", ");
    return `    ${c.id} [${tags}] ${escape(c.proposition)} — ${escape(c.asserters)}`;
  }),
  ...(e.moreClaims > 0
    ? [`    … ${e.moreClaims} more claims (read_record to see them)`]
    : []),
];

const eventSection = (read: ResolvedRead, candidates: Candidates): string[] =>
  read.occurrences.flatMap((o) => {
    const events = candidates.events[o.key] ?? [];
    return [
      `For ${o.key} "${escape(o.headline)}" (${day(o.time.start)}, ${o.time.precision}):`,
      ...(events.length > 0
        ? events.flatMap(eventLines)
        : ["  no ledger events found"]),
    ];
  });

const storySection = (candidates: Candidates): string[] => [
  "",
  "Stories that involve this document's entities:",
  ...(candidates.stories.length > 0
    ? candidates.stories.map(
        (s) =>
          `  ${s.id}: "${escape(s.title)}" — ${s.events} events, last change ${s.lastChange}`
      )
    : [NONE]),
];

const relationSection = (candidates: Candidates): string[] => [
  "",
  "Relations the ledger holds among these entities:",
  ...(candidates.relations.length > 0
    ? candidates.relations.map(
        (r) =>
          `  ${r.id}: ${escape(r.subject)} ${r.type} ${escape(r.object)} [${r.label ?? "unjudged"}]`
      )
    : [NONE]),
];

const newEntitySection = (
  read: ResolvedRead,
  candidates: Candidates
): string[] => {
  const keys = Object.keys(candidates.newEntities);
  if (keys.length === 0) {
    return [];
  }
  return [
    "",
    "Entities the roster lacked:",
    ...keys.flatMap((key) => {
      const entity = read.entities.find((e) => e.key === key);
      const found = candidates.newEntities[key] ?? { ledger: [], wikidata: [] };
      const lines = [
        ...found.ledger.map(
          (l) =>
            `    ledger ${l.id}: ${escape(l.name)} [${l.type}]${l.description ? ` — ${escape(l.description)}` : ""}`
        ),
        ...found.wikidata.map(
          (w) =>
            `    wikidata ${w.qid}: ${escape(w.label)}${w.description ? ` — ${escape(w.description)}` : ""}`
        ),
      ];
      return [
        `  ${key} "${escape(entity?.name ?? key)}":`,
        ...(lines.length > 0 ? lines : ["    nothing found"]),
      ];
    }),
  ];
};

/** What the ledger holds that the document may belong to. */
export const renderCandidates = (
  read: ResolvedRead,
  candidates: Candidates
): string =>
  [
    ...eventSection(read, candidates),
    ...storySection(candidates),
    ...relationSection(candidates),
    ...newEntitySection(read, candidates),
  ].join("\n");

const filedAs = (
  d: FileSubmission["occurrences"][number] | undefined
): string => {
  if (!d) {
    return "undecided";
  }
  if (d.decision === "attach") {
    return `attached to ${d.event}`;
  }
  if (d.decision === "new_event") {
    return `new event in ${d.story}`;
  }
  return d.with
    ? `joins the new story of ${d.with}`
    : `opens new story "${escape(d.story_title ?? "")}"`;
};

const when = (time: { start: number; precision: string }) =>
  time.precision === "day" ||
  time.precision === "hour" ||
  time.precision === "minute"
    ? day(time.start)
    : `${day(time.start)} (${time.precision})`;

const amount = (q: NonNullable<ResolvedRead["claims"][number]["quantity"]>) =>
  `${q.bound} ${q.value}${q.upper ? `–${q.upper}` : ""} ${q.measure}`;

const occurrenceTags = (o: ResolvedRead["occurrences"][number]) =>
  [
    o.type,
    when(o.time),
    o.scheduled ? "scheduled" : null,
    o.background ? "background" : null,
  ]
    .filter(Boolean)
    .join(", ");

const COVERAGE_SHOWN = 20;
const EXCERPT_CHARS = 200;

/** Sentences no claim cites (the owner's rule: extract everything), shown in the self-check. */
const renderCoverage = (missed: DocumentSentence[]): string => {
  const shown = missed
    .slice(0, COVERAGE_SHOWN)
    .map(
      (s) =>
        `[s${s.n}] ${s.text.length > EXCERPT_CHARS ? `${s.text.slice(0, EXCERPT_CHARS)}…` : s.text}`
    );
  const more =
    missed.length > COVERAGE_SHOWN
      ? [`…and ${missed.length - COVERAGE_SHOWN} more.`]
      : [];
  return [
    "No claim cites these sentences:",
    ...shown,
    ...more,
    "If one reports something (a happening, a figure, a statement, a party's position, background), add its claims in your fix, continuing your keys.",
  ].join("\n");
};

const renderNotices = (notices: string[]): string =>
  [
    "Code noticed these; each may be fine. Change only what is wrong:",
    ...notices.map((n) => `- ${n}`),
  ].join("\n");

/** A claim beside the text it rests on, as the self-check shows it. */
export const claimLines = (
  c: ResolvedRead["claims"][number],
  d?: FileSubmission["claims"][number]
): string[] => {
  const tags = [
    c.modality,
    c.central ? "central" : null,
    c.self_attested ? "self-attested" : null,
    c.time ? `dated ${when(c.time)}` : null,
    c.quantity ? amount(c.quantity) : null,
  ]
    .filter(Boolean)
    .join(", ");
  return [
    `  ${c.key} [${tags}] ${escape(c.proposition)}${d?.decision === "same_as" ? ` → same as ${d.claim}` : ""}`,
    ...c.assertions.map(
      (a) =>
        `     ${a.stance} by ${escape(a.actor_label)}${a.via.length > 0 ? ` via ${a.via.map(escape).join(" → ")}` : ""}: s${a.span.sentences.join("–s")} "${escape(a.span.text)}"`
    ),
  ];
};

/** An occurrence's line, as the self-check shows it. */
export const occurrenceLine = (o: ResolvedRead["occurrences"][number]) =>
  `${o.key} "${escape(o.headline)}" (${occurrenceTags(o)})`;

/** The self-check: the record beside the text it rests on, how it was filed, what no claim cites, and what code noticed. */
export const renderReview = (
  read: ResolvedRead,
  file: FileSubmission,
  missed: DocumentSentence[],
  notices: string[] = [],
  closing: string = REVIEW_QUESTIONS
): string => {
  const decisions = new Map(file.occurrences.map((d) => [d.key, d]));
  const claimDecisions = new Map(file.claims.map((d) => [d.key, d]));
  const body = read.occurrences.flatMap((o) => [
    `${o.key} "${escape(o.headline)}" (${occurrenceTags(o)}) → ${filedAs(decisions.get(o.key))}`,
    ...read.claims
      .filter((c) => c.occurrence === o.key)
      .flatMap((c) => claimLines(c, claimDecisions.get(c.key))),
  ]);
  const links = renderLinks(read);
  return [
    "Phase 4 of 4: check. Here is what you recorded, beside the sentences it rests on, and how you filed it.",
    "",
    "Entities:",
    ...renderEntities(read),
    "",
    ...body,
    ...(links.length > 0 ? ["", "Links and relations:", ...links] : []),
    ...(missed.length > 0 ? ["", renderCoverage(missed)] : []),
    ...(notices.length > 0 ? ["", renderNotices(notices)] : []),
    "",
    closing,
  ].join("\n");
};
