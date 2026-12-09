import {
  COMMAND_CODE_CREDITS_URL,
  commandCodeMetersSchema,
  meterHold,
} from "@world-ledger/agents/harness/commandcode-meters";
import type {
  CommandCodeMeters,
  MeterHold,
} from "@world-ledger/agents/harness/commandcode-meters";

// Command Code's meters, read at most once a minute per isolate: a captured document asks the
// gate too, and a tick captures dozens (architecture.md §4).

const METERS_TTL_MS = 60_000;
const METERS_TIMEOUT_MS = 10_000;

let kept: { at: number; meters: CommandCodeMeters | null } | null = null;

/** Command Code's meters, or null when its account endpoint does not answer. */
export const commandCodeMeters = async (
  apiKey: string,
  now: number = Date.now()
): Promise<CommandCodeMeters | null> => {
  if (kept && now - kept.at < METERS_TTL_MS) {
    return kept.meters;
  }
  let meters: CommandCodeMeters | null = null;
  try {
    const response = await fetch(COMMAND_CODE_CREDITS_URL, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(METERS_TIMEOUT_MS),
    });
    if (response.ok) {
      const parsed = commandCodeMetersSchema.safeParse(await response.json());
      meters = parsed.success ? parsed.data : null;
    }
  } catch {
    // Unreadable meters are unknown (below).
  }
  kept = { at: now, meters };
  return meters;
};

/**
 * Whether Command Code's plan holds readers back. Its account endpoint failing holds nothing: an
 * outage of the meters is not one of the models, and the day's budget still binds.
 */
export const commandCodeHold = async (
  apiKey: string,
  now: number = Date.now()
): Promise<MeterHold> => {
  const meters = await commandCodeMeters(apiKey, now);
  return meters ? meterHold(meters) : { held: false };
};

/** Forgets the last reading, for tests. */
export const forgetMeters = (): void => {
  kept = null;
};
