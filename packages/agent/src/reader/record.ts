import type { ResolvedRead } from "@world-ledger/ledger/contracts/check-read";

import { escape } from "./render-text";

// The reader's own record, rendered for phases that start fresh: the filing sees what it is filing,
// and the self-check sees the entities and links beside the claims it lays out.

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const renderEntities = (read: ResolvedRead): string[] =>
  read.entities.map(
    (e) =>
      `  ${e.key} ${escape(e.name)} [${e.type}]${e.ref ? ` = ${e.ref}` : " (roster lacked it)"}${e.surface === e.name ? "" : ` written "${escape(e.surface)}"`}`
  );

export const renderLinks = (read: ResolvedRead): string[] => [
  ...read.claim_links.map((l) => `  ${l.claim} ${l.kind} ${l.other}`),
  ...read.relations.map(
    (r, i) =>
      `  relation ${i}: ${r.subject} ${r.type} ${r.object} (${r.stance}, from ${r.claim})`
  ),
];

/** What the filing decides about: entities, occurrences and their claims, links. */
export const renderRecord = (read: ResolvedRead): string => {
  const links = renderLinks(read);
  return [
    "Entities:",
    ...renderEntities(read),
    "Occurrences and their claims:",
    ...read.occurrences.flatMap((o) => [
      `  ${o.key} "${escape(o.headline)}" (${o.type}, ${day(o.time.start)}${o.background ? ", background" : ""}${o.scheduled ? ", scheduled" : ""})`,
      ...read.claims
        .filter((c) => c.occurrence === o.key)
        .map(
          (c) =>
            `    ${c.key} [${c.modality}${c.central ? ", central" : ""}] ${escape(c.proposition)}`
        ),
    ]),
    ...(links.length > 0 ? ["Links and relations:", ...links] : []),
  ].join("\n");
};
