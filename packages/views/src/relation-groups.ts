import { relationName } from "./format";
import type { EntityChip, RelationView } from "./views/base";

// Ties that hold both ways: on Russia's page "allied with" gathers North Korea and China whichever
// way round their claims put it.
const TWO_WAY = new Set(["allied_with", "at_war_with", "negotiates_with"]);

// A group's label stands alone above its names, where "in" says too little.
const LABEL_NAMES: Record<string, string> = { located_in: "located in" };

export interface RelationRow {
  relation: RelationView;
  // The party at the tie's other end: the row's name, and where it recentres.
  other: EntityChip;
}

export interface RelationGroup {
  key: string;
  label: string;
  rows: RelationRow[];
}

const capital = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1);

/**
 * An entity's relations gathered by what ties them, read from its own side (design.md §3): its
 * name is said once, in a label, not at the end of every row (9 Dec: all 19 rows of Russia's page
 * ended "…Russia"). Groups keep the order of their first relation, so the most important lead.
 */
export const relationGroups = (
  relations: readonly RelationView[],
  self: Pick<EntityChip, "id" | "name">
): RelationGroup[] => {
  const groups = new Map<string, RelationGroup>();
  for (const relation of relations) {
    const outgoing = relation.subject.id === self.id;
    const fromSelf = outgoing || TWO_WAY.has(relation.type);
    const words = capital(
      LABEL_NAMES[relation.type] ?? relationName(relation.type)
    );
    const key = `${relation.type}${fromSelf ? ">" : "<"}`;
    const group = groups.get(key) ?? {
      key,
      label: fromSelf ? words : `${words} ${self.name}`,
      rows: [],
    };
    group.rows.push({
      relation,
      other: outgoing ? relation.object : relation.subject,
    });
    groups.set(key, group);
  }
  return [...groups.values()];
};
