import type { WikidataHit } from "@world-ledger/agents/reader/ports";
import { WikidataBusyError } from "@world-ledger/agents/wikidata/busy-error";
import { createWikidata } from "@world-ledger/agents/wikidata/search";
import type { WikidataItem } from "@world-ledger/domain/wikidata";
import { DurableObject } from "cloudflare:workers";

import type { WikidataRpc } from "../rpc";

// Every reader asks Wikidata through this one object. The whole pipeline then sends one request at a
// time, as Wikidata's robot policy asks however many sessions run at once, stays under its 200
// requests a minute for a bot with a compliant User-Agent (counted by the contact it gives, not by
// IP), honours a 429's Retry-After, and asks about a name once a month: names repeat across
// documents (states, leaders, ministries), and a kept answer is free. findings.md §5.

const USER_AGENT = "WorldLedgerBot/0.1 (https://worldledger.co.uk)";
const KEPT_MS = 30 * 86_400_000;
// An item is kept as the client read it, so a change to how items are read bumps this. Items kept
// before the client passed over countries that no longer exist still named the USSR as five
// Russian officials' country after the fix: every "read again" got the kept item (findings.md §10).
const ITEM_VERSION = 2;
// Between the starts of two requests, on top of waiting for the answer to the last: at most 150 a
// minute.
const SPACING_MS = 400;

interface HitRecord extends Record<string, SqlStorageValue> {
  hits: string;
  at: number;
}

const keyOf = (query: string, language: string): string =>
  `${language}:${query.trim().toLowerCase()}`;

export class WikidataGate extends DurableObject<Env> implements WikidataRpc {
  private tail: Promise<unknown> = Promise.resolve();
  // Until when Wikidata asked us to wait; asking sooner only fails.
  private pausedUntil = 0;

  private readonly wikidata = createWikidata({
    fetch: (input, init) => fetch(input, init),
    userAgent: USER_AGENT,
    wait: (ms) => scheduler.wait(ms),
    spacingMs: SPACING_MS,
  });

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      "create table if not exists hits (key text primary key, hits text not null, at integer not null)"
    );
  }

  search(query: string, language = "en"): Promise<WikidataHit[]> {
    const key = keyOf(query, language);
    const kept = this.kept(key);
    if (kept) {
      return Promise.resolve(kept);
    }
    // Asked again while waiting its turn: the first answer serves both.
    return this.serial(async () => {
      const again = this.kept(key);
      if (again) {
        return again;
      }
      this.checkPause();
      const hits = await this.wikidata
        .search(query, language)
        .catch((error: unknown) => {
          if (error instanceof WikidataBusyError) {
            this.pausedUntil = Date.now() + error.retryAfterMs;
          }
          throw error;
        });
      this.ctx.storage.sql.exec(
        "insert or replace into hits (key, hits, at) values (?, ?, ?)",
        key,
        JSON.stringify(hits),
        Date.now()
      );
      return hits;
    });
  }

  /** An item's facts for the entity editor: two or three requests, kept for a month. */
  item(qid: string): Promise<WikidataItem | null> {
    const key = `item:v${ITEM_VERSION}:${qid}`;
    const kept = this.keptJson<WikidataItem | null>(key);
    if (kept !== undefined) {
      return Promise.resolve(kept);
    }
    return this.serial(async () => {
      const again = this.keptJson<WikidataItem | null>(key);
      if (again !== undefined) {
        return again;
      }
      this.checkPause();
      const item = await this.wikidata.item(qid).catch((error: unknown) => {
        if (error instanceof WikidataBusyError) {
          this.pausedUntil = Date.now() + error.retryAfterMs;
        }
        throw error;
      });
      this.ctx.storage.sql.exec(
        "insert or replace into hits (key, hits, at) values (?, ?, ?)",
        key,
        JSON.stringify(item),
        Date.now()
      );
      return item;
    });
  }

  private keptJson<T>(key: string): T | undefined {
    const [row] = this.ctx.storage.sql
      .exec<HitRecord>("select hits, at from hits where key = ?", key)
      .toArray();
    return row && Date.now() - row.at < KEPT_MS
      ? (JSON.parse(row.hits) as T)
      : undefined;
  }

  private checkPause(): void {
    const left = this.pausedUntil - Date.now();
    if (left > 0) {
      throw new WikidataBusyError(left);
    }
  }

  private kept(key: string): WikidataHit[] | null {
    const [row] = this.ctx.storage.sql
      .exec<HitRecord>("select hits, at from hits where key = ?", key)
      .toArray();
    return row && Date.now() - row.at < KEPT_MS
      ? (JSON.parse(row.hits) as WikidataHit[])
      : null;
  }

  /** One request in flight at a time: each waits for the last to finish. */
  private async serial<T>(work: () => Promise<T>): Promise<T> {
    const previous = this.tail;
    const lock = Promise.withResolvers<null>();
    this.tail = lock.promise;
    try {
      await previous;
      return await work();
    } finally {
      lock.resolve(null);
    }
  }
}
