import type {
  FilePatch,
  FileSubmission,
  ReadPatch,
  ReadSubmission,
} from "./reader";

// The self-check's corrections, applied by key, so a fix never has to restate the whole record.

const byKey = <T extends { key: string }>(
  items: T[],
  replacements: T[]
): T[] => {
  const replaced = new Map(replacements.map((r) => [r.key, r]));
  const kept = items.map((item) => replaced.get(item.key) ?? item);
  const known = new Set(items.map((i) => i.key));
  return [...kept, ...replacements.filter((r) => !known.has(r.key))];
};

export const applyReadPatch = (
  read: ReadSubmission,
  patch: ReadPatch
): ReadSubmission => {
  const remove = new Set(patch.remove);
  const keep = <T extends { key: string }>(items: T[]) =>
    items.filter((i) => !remove.has(i.key));
  return {
    entities: keep(byKey(read.entities, patch.entities)),
    occurrences: keep(byKey(read.occurrences, patch.occurrences)),
    claims: keep(byKey(read.claims, patch.claims)),
    claim_links: (patch.claim_links ?? read.claim_links).filter(
      (l) => !(remove.has(l.claim) || remove.has(l.other))
    ),
    relations: (patch.relations ?? read.relations).filter(
      (r) => !remove.has(r.claim)
    ),
  };
};

export const applyFilePatch = (
  file: FileSubmission,
  patch: FilePatch,
  removed: ReadonlySet<string>
): FileSubmission => {
  const keep = <T extends { key: string }>(items: T[]) =>
    items.filter((i) => !removed.has(i.key));
  const relations = new Map(file.relations.map((r) => [r.index, r]));
  for (const r of patch.relations) {
    relations.set(r.index, r);
  }
  return {
    entities: keep(byKey(file.entities, patch.entities)),
    occurrences: keep(byKey(file.occurrences, patch.occurrences)),
    claims: keep(byKey(file.claims, patch.claims)),
    relations: [...relations.values()].toSorted((a, b) => a.index - b.index),
    updates: (patch.updates ?? file.updates).filter(
      (u) => !removed.has(u.occurrence)
    ),
    markers: (patch.markers ?? file.markers).filter(
      (m) => !removed.has(m.subject)
    ),
  };
};

/** Whether a patch changes anything: a fix that changes nothing is not a fix. */
export const patchChanges = (
  read: ReadPatch | null | undefined,
  file: FilePatch | null | undefined
): boolean =>
  Boolean(
    (read &&
      (read.entities.length > 0 ||
        read.occurrences.length > 0 ||
        read.claims.length > 0 ||
        read.remove.length > 0 ||
        read.claim_links ||
        read.relations)) ||
    (file &&
      (file.entities.length > 0 ||
        file.occurrences.length > 0 ||
        file.claims.length > 0 ||
        file.relations.length > 0 ||
        file.updates ||
        file.markers))
  );
