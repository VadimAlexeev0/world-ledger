import type { Database } from "@world-ledger/db";
import { FIT } from "@world-ledger/domain/fit";
import { slugify } from "@world-ledger/domain/keys";
import { sql } from "drizzle-orm";

import type { Statement } from "./statements";

// Renaming a topic (owner, 21 Oct 2026): a topic keeps the name it was first given, so one named
// in a party's terms ("Settler violence in Judea and Samaria") stays so until someone renames it.
// The owner renames from the topic's page, a story editor in its edition; both are corrections
// the console lists, and an undo puts the old name back.

const { min: TOPIC_NAME_MIN, max: TOPIC_NAME_MAX } = FIT.topicName;

/** What a rename correction keeps, so an undo can put the old name back. */
export interface Renamed {
  renamed: { from: string; to: string };
}

export const isRenamed = (payload: unknown): payload is Renamed =>
  typeof payload === "object" &&
  payload !== null &&
  "renamed" in payload &&
  typeof (payload as Renamed).renamed?.from === "string";

const setName = (db: Database, id: string, name: string): Statement =>
  db.run(sql`update topic set name = ${name}, slug = ${slugify(name)},
    updated_at = ${Date.now()} where id = ${id}`) as Statement;

/** The statement that renames a topic and the payload its correction keeps, or why it cannot. */
export const renameTopic = async (
  db: Database,
  id: string,
  raw: string
): Promise<
  { statements: Statement[]; payload: Renamed } | { invalid: string[] }
> => {
  const name = raw.trim().replaceAll(/\s+/gu, " ");
  if (name.length < TOPIC_NAME_MIN || name.length > TOPIC_NAME_MAX) {
    return {
      invalid: [
        `a topic's name runs ${TOPIC_NAME_MIN} to ${TOPIC_NAME_MAX} characters`,
      ],
    };
  }
  const now = await db.get<{ name: string }>(
    sql`select name from topic where id = ${id}`
  );
  if (!now) {
    return { invalid: [`no topic ${id}`] };
  }
  if (now.name === name) {
    return { invalid: [`topic ${id} is already named "${name}"`] };
  }
  const taken = await db.get<{ id: string }>(
    sql`select id from topic where slug = ${slugify(name)} and id <> ${id}`
  );
  if (taken) {
    return {
      invalid: [`topic ${taken.id} already has the name "${name}"`],
    };
  }
  return {
    statements: [setName(db, id, name)],
    payload: { renamed: { from: now.name, to: name } },
  };
};

/** The statement that puts a renamed topic's old name back. */
export const undoRename = (
  db: Database,
  id: string,
  payload: Renamed
): Statement => setName(db, id, payload.renamed.from);
