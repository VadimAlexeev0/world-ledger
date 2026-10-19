import { eq } from "drizzle-orm";

import type { Database } from "./index";
import { ledgerSlots, ledgerVersion, setting } from "./schema/app";
import type { LedgerSlot } from "./schema/app";

export type LedgerVersion = typeof ledgerVersion.$inferSelect;

// The version every page reads, the admin's included: one global switch, no per-reader choice.
const SITE_LEDGER = "site_ledger";
export const PRIMARY_SLOT: LedgerSlot = "a";

const isSlot = (value: string): value is LedgerSlot =>
  (ledgerSlots as readonly string[]).includes(value);

/**
 * A version's key names its workflows, Durable Objects and queued work. Slot a at generation 0
 * keeps the plain names it had before versions existed; any other version is prefixed, and a
 * wipe's new generation never meets the old one's state.
 */
export const ledgerKey = ({
  slot,
  generation,
}: Pick<LedgerVersion, "slot" | "generation">): string =>
  slot === PRIMARY_SLOT && generation === 0 ? slot : `${slot}${generation}`;

const KEY = /^(?<slot>[a-z])(?<generation>\d+)?$/u;

export const parseLedgerKey = (
  key: string
): { slot: LedgerSlot; generation: number } | null => {
  const match = KEY.exec(key);
  const slot = match?.groups?.slot;
  if (!(slot && isSlot(slot))) {
    return null;
  }
  return { slot, generation: Number(match.groups?.generation ?? 0) };
};

const primaryVersion = {
  slot: PRIMARY_SLOT,
  name: "Classic",
  pipeline: "classic",
  startsAt: new Date(0),
} as const;

/** Every claimed version, slot order; slot a always exists. */
export const ledgerVersions = async (
  core: Database
): Promise<LedgerVersion[]> => {
  let rows = await core.select().from(ledgerVersion);
  if (!rows.some((v) => v.slot === PRIMARY_SLOT)) {
    await core
      .insert(ledgerVersion)
      .values(primaryVersion)
      .onConflictDoNothing();
    rows = await core.select().from(ledgerVersion);
  }
  return rows.toSorted((a, b) => a.slot.localeCompare(b.slot));
};

export const ledgerVersionOf = async (
  core: Database,
  slot: LedgerSlot
): Promise<LedgerVersion | null> => {
  const versions = await ledgerVersions(core);
  return versions.find((v) => v.slot === slot) ?? null;
};

export const siteSlot = async (core: Database): Promise<LedgerSlot> => {
  const [row] = await core
    .select({ value: setting.value })
    .from(setting)
    .where(eq(setting.key, SITE_LEDGER))
    .limit(1);
  return row && isSlot(row.value) ? row.value : PRIMARY_SLOT;
};

export const setSiteSlot = async (core: Database, slot: LedgerSlot) => {
  await core
    .insert(setting)
    .values({ key: SITE_LEDGER, value: slot })
    .onConflictDoUpdate({ target: setting.key, set: { value: slot } });
};

/** The version the site shows; it falls back to slot a when the chosen slot was released. */
export const siteVersion = async (core: Database): Promise<LedgerVersion> => {
  const [slot, versions] = await Promise.all([
    siteSlot(core),
    ledgerVersions(core),
  ]);
  const primary = versions.find((v) => v.slot === PRIMARY_SLOT);
  const chosen = versions.find((v) => v.slot === slot) ?? primary;
  if (!chosen) {
    throw new Error("The primary ledger version is missing");
  }
  return chosen;
};
