import type {
  WikidataItems,
  Wikidata,
} from "@world-ledger/agents/wikidata/search";
import { localD1 } from "@world-ledger/db/local";
import type { LocalD1 } from "@world-ledger/db/local";
import { entity } from "@world-ledger/db/schema/ledger";
import { emptyUpkeep } from "@world-ledger/domain/contracts/check-upkeep";
import { identityKey } from "@world-ledger/domain/keys";
import type { WikidataItem } from "@world-ledger/domain/wikidata";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ownerFix } from "../src/audit/owner-fix";
import { correct } from "../src/correct";
import { fileDocument } from "../src/filing/file";
import { applyProfile } from "../src/profile/apply";
import { loadDossier } from "../src/profile/dossier";
import { PROFILE_REST_MS, materialChange } from "../src/profile/material";
import type { ProfileReceipt, ProfileWrite } from "../src/profile/types";
import { filingOf, loadFixture, receiptOf, seedDocument } from "./helpers";

let local: LocalD1;
let ids: Record<string, string>;

const NETANYAHU_QID = "Q43723";

const item: WikidataItem = {
  qid: NETANYAHU_QID,
  label: "Benjamin Netanyahu",
  description: "Prime Minister of Israel",
  aliases: ["Bibi", "Bibi Netanyahu", "BN"],
  country: "IL",
  coordinates: null,
  images: [{ file: "Benjamin Netanyahu 2023.jpg", kind: "image" }],
  facts: [
    {
      id: `${NETANYAHU_QID}/P39`,
      property: "P39",
      label: "position held",
      values: [
        {
          text: "Prime Minister of Israel",
          qid: "Q1",
          start: "2022-12-29",
          end: null,
        },
      ],
    },
  ],
};

const wikidata: Wikidata & WikidataItems = {
  search: () =>
    Promise.resolve([
      {
        qid: NETANYAHU_QID,
        label: "Benjamin Netanyahu",
        description: "Prime Minister of Israel",
      },
    ]),
  item: (qid) => Promise.resolve(qid === NETANYAHU_QID ? item : null),
};

beforeEach(async () => {
  local = await localD1();
  const fixture = loadFixture("anadolu-haiku");
  await seedDocument(local, fixture);
  ({ ids } = receiptOf(await fileDocument(local.db, filingOf(fixture))));
});

afterEach(async () => {
  await local.dispose();
});

const write = (over: Partial<ProfileWrite>): ProfileWrite => ({
  sessionId: "ses_test",
  entityId: ids.e2 ?? "",
  revision: 1,
  upkeep: emptyUpkeep(),
  description: null,
  edition: null,
  item: null,
  ...over,
});

const applied = async (w: ProfileWrite): Promise<ProfileReceipt> => {
  const outcome = await applyProfile(local.db, w);
  if (!("receipt" in outcome)) {
    throw new Error(outcome.invalid.join("; "));
  }
  return outcome.receipt;
};

const lineOf = async (id: string | undefined) => {
  const row = await local.db.get<{ description: string | null }>(
    sql`select description from entity where id = ${id ?? ""}`
  );
  return row?.description;
};

// The owner's line (9 Dec): set from the entity's menu, kept by the entity editor until undone.
describe("an entity's line set by the owner", () => {
  it("stands against the editor's line until the owner undoes it", async () => {
    const before = await lineOf(ids.e2);
    const set = await ownerFix(local.db, {
      key: "line-1",
      author: "owner",
      fix: {
        kind: "describe",
        entityId: ids.e2 ?? "",
        line: " Prime Minister of Israel since 2022. ",
      },
      reason: "Wikidata's line read as ours",
    });
    expect("receipt" in set).toBe(true);
    expect(await lineOf(ids.e2)).toBe("Prime Minister of Israel since 2022");
    await applied(write({ description: "Israeli politician" }));
    expect(await lineOf(ids.e2)).toBe("Prime Minister of Israel since 2022");
    const undone = await correct(local.db, {
      key: "line-undo",
      author: "owner",
      subject: { kind: "entity", id: ids.e2 ?? "" },
      action: "undo",
      reason: "back",
    });
    expect("receipt" in undone).toBe(true);
    expect(await lineOf(ids.e2)).toBe(before);
    await applied(write({ revision: 2, description: "Israeli politician" }));
    expect(await lineOf(ids.e2)).toBe("Israeli politician");
  });

  it("refuses a line longer than one line", async () => {
    const long = await ownerFix(local.db, {
      key: "line-long",
      author: "owner",
      fix: { kind: "describe", entityId: ids.e2 ?? "", line: "x".repeat(81) },
      reason: "too long",
    });
    expect("invalid" in long).toBe(true);
  });
});

describe("the dossier", () => {
  it("gathers what the ledger holds about an entity, the claims about it first", async () => {
    const dossier = await loadDossier(local.db, wikidata, ids.e2 ?? "");
    expect(dossier?.entity.name).toBe("Benjamin Netanyahu");
    expect(dossier?.item).toBeNull();
    expect(dossier?.wikidataHits.map((h) => h.qid)).toEqual([NETANYAHU_QID]);
    expect(dossier?.relations).toHaveLength(1);
    expect(dossier?.relations[0]?.type).toBe("leads");
    const claims = new Map(dossier?.claims.map((c) => [c.id, c]));
    // It backs the relation, and names him.
    expect(claims.get(ids.c11 ?? "")?.ties).toEqual(
      expect.arrayContaining(["backs_relation", "named"])
    );
    // The Gaza toll names neither him nor an event he acts in: left out.
    expect(claims.has(ids.c19 ?? "")).toBe(false);
    expect(dossier?.named.map((e) => e.name)).toEqual(
      expect.arrayContaining(["Israel", "Donald Trump", "Yoav Gallant"])
    );
    expect(dossier?.profile).toBeNull();
    expect(dossier?.revision).toBe(0);
  });
});

describe("materiality", () => {
  it("wants a first profile once enough is known, and only enrichment for a bystander", async () => {
    const netanyahu = await materialChange(local.db, ids.e2 ?? "");
    expect(netanyahu.mode).toBe("edit");
    // South Africa: one claim it asserts; its QID was never read.
    const southAfrica = await materialChange(local.db, ids.e12 ?? "");
    expect(southAfrica.mode).toBe("enrich");
    expect(southAfrica.reason).toContain("4 needed");
  });

  it("wants no new profile until something material happens", async () => {
    const claimId = ids.c11 ?? "";
    await applied(
      write({
        edition: {
          profile: [
            {
              text: "Benjamin Netanyahu is Israel's prime minister.",
              cites: [claimId],
              check: { status: "confirmed" },
            },
          ],
        },
      })
    );
    const after = await materialChange(local.db, ids.e2 ?? "");
    expect(after.mode).toBe("skip");
    await local.db.run(
      sql`update claim set label = 'contested', label_changed_at = ${Date.now() + 10_000} where id = ${claimId}`
    );
    const changed = await materialChange(local.db, ids.e2 ?? "");
    expect(changed).toEqual({
      mode: "edit",
      reason: "since revision 1: 1 cited claim changed",
    });
  });

  // findings.md §10: re-profiling the busiest entities after every story starved the readers.
  it("lets new claims wait until a profile has rested, and counts them all after", async () => {
    await applied(
      write({
        edition: {
          profile: [
            {
              text: "Benjamin Netanyahu is Israel's prime minister.",
              cites: [ids.c11 ?? ""],
              check: { status: "confirmed" },
            },
          ],
        },
      })
    );
    const edition = await local.db.get<{ at: number }>(
      sql`select created_at as at from edition where subject_kind = 'entity' and subject_id = ${ids.e2} order by revision desc limit 1`
    );
    const at = edition?.at ?? 0;
    await local.db.run(
      sql`update claim set created_at = ${at + 60_000} where id = ${ids.c11}`
    );
    const soon = await materialChange(
      local.db,
      ids.e2 ?? "",
      at + 2 * 3_600_000
    );
    expect(soon.mode).toBe("skip");
    expect(soon.reason).toContain(
      "1 new claim about it wait until it is 6 hours old"
    );
    const later = await materialChange(
      local.db,
      ids.e2 ?? "",
      at + PROFILE_REST_MS
    );
    expect(later).toEqual({
      mode: "edit",
      reason: "since revision 1: 1 new claim about it",
    });
  });

  // The first night live left "US political party" under Tim Walz and the USSR as five Russian
  // officials' country; neither healed, for nothing else about them changed (findings.md §10).
  it("wants an edit for a line that names another kind of thing, and a new read for a dead country", async () => {
    await applied(
      write({
        edition: {
          profile: [
            {
              text: "Benjamin Netanyahu is Israel's prime minister.",
              cites: [ids.c11 ?? ""],
              check: { status: "confirmed" },
            },
          ],
        },
        item,
        upkeep: { ...emptyUpkeep(), qid: NETANYAHU_QID },
      })
    );
    const unchanged = await materialChange(local.db, ids.e2 ?? "");
    expect(unchanged.mode).toBe("skip");
    await local.db.run(
      sql`update entity set description = 'Israeli political party' where id = ${ids.e2}`
    );
    expect(await materialChange(local.db, ids.e2 ?? "")).toEqual({
      mode: "edit",
      reason: "since revision 1: its line names a body and its type is person",
    });
    await local.db.run(
      sql`update entity set description = 'Prime minister of Israel', wikidata = json_set(wikidata, '$.country', 'SU') where id = ${ids.e2}`
    );
    const deadCountry = await materialChange(local.db, ids.e2 ?? "");
    expect(deadCountry.mode).toBe("enrich");
  });
});

const leadsRelation = async (): Promise<string> => {
  const row = await local.db.get<{ id: string }>(
    sql`select id from relation where subject_id = ${ids.e2} and type = 'leads'`
  );
  return row?.id ?? "";
};

const fullWrite = (relationId: string): ProfileWrite =>
  write({
    upkeep: {
      relations: [
        {
          relation: relationId,
          from: "2022-12-29",
          to: null,
          datedBy: [`${NETANYAHU_QID}/P39`],
          add: [{ claim: ids.c10 ?? "", stance: "backs" }],
          drop: [],
        },
      ],
      newRelations: [
        {
          subject: ids.e1 ?? "",
          type: "backs",
          object: ids.e2 ?? "",
          from: null,
          to: null,
          datedBy: [],
          backing: [{ claim: ids.c2 ?? "", stance: "backs" }],
          reason: null,
        },
      ],
      qid: NETANYAHU_QID,
      duplicates: [{ entity: ids.e3 ?? "", reason: "a test" }],
      markers: [],
    },
    description: "Prime minister of Israel",
    item,
    edition: {
      profile: [
        {
          text: "[Donald Trump](ent_x) endorsed Netanyahu.",
          cites: [ids.c2 ?? ""],
          check: { status: "confirmed" },
        },
      ],
    },
  });

describe("applyProfile", () => {
  it("writes Wikidata enrichment: the ID, line, country, image, facts and useful aliases", async () => {
    const receipt = await applied(fullWrite(await leadsRelation()));
    expect(receipt.replayed).toBe(false);
    expect(receipt.mergedInto).toBeNull();
    const row = await local.db.get<{
      qid: string;
      description: string;
      country: string;
      image: string;
      wikidata: string;
    }>(
      sql`select qid, description, country, image, wikidata from entity where id = ${ids.e2}`
    );
    expect(row?.qid).toBe(NETANYAHU_QID);
    expect(row?.description).toBe("Prime minister of Israel");
    expect(row?.country).toBe("IL");
    expect(JSON.parse(row?.image ?? "{}").file).toBe(
      "Benjamin Netanyahu 2023.jpg"
    );
    expect(JSON.parse(row?.wikidata ?? "{}").facts).toHaveLength(1);
    const aliases = await local.db.all<{ key: string }>(
      sql`select alias_key as key from entity_alias where entity_id = ${ids.e2}`
    );
    expect(aliases.map((a) => a.key)).toContain(identityKey("Bibi"));
    // "BN" is too short to match documents by.
    expect(aliases.map((a) => a.key)).not.toContain("bn");
  });

  it("writes relation dates, backing and labels, the edition, and a duplicate proposal", async () => {
    const relationId = await leadsRelation();
    const receipt = await applied(fullWrite(relationId));
    const relation = await local.db.get<{
      validFrom: string;
      label: string;
      backing: number;
    }>(sql`
      select valid_from as validFrom, label,
        (select count(*) from relation_claim where relation_id = r.id) as backing
      from relation r where id = ${relationId}`);
    expect(relation).toEqual({
      validFrom: "2022-12-29",
      label: "unverified",
      backing: 2,
    });
    const created = await local.db.get<{ type: string; label: string }>(
      sql`select type, label from relation where id = ${receipt.ids.n0}`
    );
    expect(created).toEqual({ type: "backs", label: "unverified" });
    const markers = await local.db.all<{ kind: string }>(
      sql`select kind from marker where subject_id = ${ids.e2} and origin = 'model'`
    );
    expect(markers.map((m) => m.kind)).toEqual(["duplicate_suspected"]);
    const edition = await local.db.get<{ revision: number; body: string }>(
      sql`select revision, body from edition where subject_kind = 'entity' and subject_id = ${ids.e2}`
    );
    expect(edition?.revision).toBe(1);
    expect(JSON.parse(edition?.body ?? "{}").profile).toHaveLength(1);
  });

  it("returns the first receipt for a replay, and proposes a duplicate once", async () => {
    const receipt = await applied(fullWrite(await leadsRelation()));
    const again = await applied(write({ description: "Something else" }));
    expect(again.replayed).toBe(true);
    expect(again.seq).toBe(receipt.seq);
    await applied(
      write({
        revision: 2,
        upkeep: {
          ...emptyUpkeep(),
          duplicates: [{ entity: ids.e3 ?? "", reason: "again" }],
        },
      })
    );
    const count = await local.db.get<{ n: number }>(
      sql`select count(*) as n from marker where kind = 'duplicate_suspected'`
    );
    expect(count?.n).toBe(1);
  });

  it("merges an entity given the Wikidata ID another entity holds", async () => {
    const survivor = "ent_survivor";
    await local.db.insert(entity).values({
      id: survivor,
      type: "person",
      name: "Bibi Netanyahu",
      nameKey: identityKey("Bibi Netanyahu"),
      qid: NETANYAHU_QID,
    });
    const receipt = await applied(
      write({
        upkeep: { ...emptyUpkeep(), qid: NETANYAHU_QID },
        edition: {
          profile: [
            {
              text: "Netanyahu leads Israel.",
              cites: [ids.c11 ?? ""],
              check: { status: "confirmed" },
            },
          ],
        },
      })
    );
    expect(receipt.mergedInto).toBe(survivor);
    expect(receipt.touched.entity).toEqual([ids.e2, survivor]);
    const merged = await local.db.get<{ mergedInto: string }>(
      sql`select merged_into as mergedInto from entity where id = ${ids.e2}`
    );
    expect(merged?.mergedInto).toBe(survivor);
    const roles = await local.db.all<{ entityId: string }>(
      sql`select distinct entity_id as entityId from event_entity where entity_id in (${ids.e2}, ${survivor})`
    );
    expect(roles).toEqual([{ entityId: survivor }]);
    const relation = await local.db.get<{ subjectId: string }>(
      sql`select subject_id as subjectId from relation where type = 'leads' and object_id = ${ids.e4}`
    );
    expect(relation?.subjectId).toBe(survivor);
    // The page is the survivor's editor's to write.
    const editions = await local.db.get<{ n: number }>(
      sql`select count(*) as n from edition`
    );
    expect(editions?.n).toBe(0);
  });

  it("numbers an edition past the latest, and refuses an entity that has gone", async () => {
    await local.db.run(
      sql`insert into edition (subject_kind, subject_id, revision, body) values ('entity', ${ids.e2}, 5, '{}')`
    );
    const receipt = await applied(
      write({
        revision: 3,
        edition: {
          profile: [
            {
              text: "Netanyahu is Israel's prime minister.",
              cites: [ids.c11 ?? ""],
              check: { status: "confirmed" },
            },
          ],
        },
      })
    );
    expect(receipt.ids.revision).toBe("6");
    const gone = await applyProfile(
      local.db,
      write({ entityId: "ent_nobody", revision: 1 })
    );
    expect(gone).toEqual({
      invalid: ["entity ent_nobody is no longer in the ledger"],
    });
  });
});
