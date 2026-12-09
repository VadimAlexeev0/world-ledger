import { z } from "zod";

// Command Code's own meters (operations.md, "What spends"): the plan's credit left and its rolling
// windows, as its account endpoint `/alpha/billing/credits` reports them. When a window is spent
// it refuses every call, so a reader started then fails and its document is lost to the sweep;
// readers wait instead, until the window resets (owner, 9 Dec 2026: no budget of our own, use
// the plan's whole allowance).

export const COMMAND_CODE_CREDITS_URL =
  "https://api.commandcode.ai/alpha/billing/credits";

// Room a tick's readers need: sessions started before the check still spend after it.
export const METER_MARGIN_USD = 1;

const windowSchema = z.object({
  used: z.number(),
  cap: z.number(),
  exceeded: z.boolean().nullish(),
  resetAt: z.number().nullish(),
});

export const commandCodeMetersSchema = z.object({
  credits: z.object({
    monthlyCredits: z.number(),
    purchasedCredits: z.number().nullish(),
    freeCredits: z.number().nullish(),
  }),
  windowLimits: z
    .object({
      limited: z.boolean().nullish(),
      exceeded: z.unknown().nullish(),
      fiveHour: windowSchema.nullish(),
      weekly: windowSchema.nullish(),
    })
    .nullish(),
});

export type CommandCodeMeters = z.infer<typeof commandCodeMetersSchema>;

export type MeterHold =
  | { held: false }
  | { held: true; reason: string; until: number | null };

/** Whether the plan has room for a tick's readers: credit left, and both windows short of cap. */
export const meterHold = (meters: CommandCodeMeters): MeterHold => {
  const { credits, windowLimits } = meters;
  const credit =
    credits.monthlyCredits +
    (credits.purchasedCredits ?? 0) +
    (credits.freeCredits ?? 0);
  if (credit < METER_MARGIN_USD) {
    return { held: true, reason: "the plan's credit is spent", until: null };
  }
  const windows = [
    ["five-hour", windowLimits?.fiveHour],
    ["weekly", windowLimits?.weekly],
  ] as const;
  for (const [name, window] of windows) {
    if (
      window &&
      (window.exceeded === true || window.cap - window.used < METER_MARGIN_USD)
    ) {
      return {
        held: true,
        reason: `the ${name} window is spent`,
        until: window.resetAt ?? null,
      };
    }
  }
  if (windowLimits?.exceeded) {
    return { held: true, reason: "a usage window is spent", until: null };
  }
  return { held: false };
};

/** What the console shows of the plan (design.md §13.2): credit left and each window's use. */
export interface PlanMeters {
  credit: number;
  windows: {
    name: "5 hours" | "week";
    used: number;
    cap: number;
    resetAt: number | null;
  }[];
}

export const planMeters = (meters: CommandCodeMeters): PlanMeters => {
  const { credits, windowLimits } = meters;
  const windows = (
    [
      ["5 hours", windowLimits?.fiveHour],
      ["week", windowLimits?.weekly],
    ] as const
  ).flatMap(([name, window]) =>
    window
      ? [
          {
            name,
            used: window.used,
            cap: window.cap,
            resetAt: window.resetAt ?? null,
          },
        ]
      : []
  );
  return {
    credit:
      credits.monthlyCredits +
      (credits.purchasedCredits ?? 0) +
      (credits.freeCredits ?? 0),
    windows,
  };
};
