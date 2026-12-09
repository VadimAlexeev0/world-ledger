import {
  COMMAND_CODE_CREDITS_URL,
  commandCodeMetersSchema,
  meterHold,
} from "@world-ledger/agents/harness/commandcode-meters";
import type { MeterHold } from "@world-ledger/agents/harness/commandcode-meters";

// Command Code's meters, read at most once a minute per isolate: a captured document asks the
// gate too, and a tick captures dozens (architecture.md §4).

const METERS_TTL_MS = 60_000;
const METERS_TIMEOUT_MS = 10_000;

let held: { at: number; hold: MeterHold } | null = null;

/**
 * Whether Command Code's plan holds readers back. Its account endpoint failing holds nothing: an
 * outage of the meters is not one of the models, and the day's budget still binds.
 */
export const commandCodeHold = async (
  apiKey: string,
  now: number = Date.now()
): Promise<MeterHold> => {
  if (held && now - held.at < METERS_TTL_MS) {
    return held.hold;
  }
  let hold: MeterHold = { held: false };
  try {
    const response = await fetch(COMMAND_CODE_CREDITS_URL, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(METERS_TIMEOUT_MS),
    });
    if (response.ok) {
      const meters = commandCodeMetersSchema.safeParse(await response.json());
      if (meters.success) {
        hold = meterHold(meters.data);
      }
    }
  } catch {
    // Unreadable meters hold nothing (above).
  }
  held = { at: now, hold };
  return hold;
};

/** Forgets the last reading, for tests. */
export const forgetMeters = (): void => {
  held = null;
};
