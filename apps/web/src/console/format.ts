import { compactNumber, plainNumber } from "@world-ledger/views/format";

// The console's numbers (design.md §13.1): money to the cent, a fraction of a cent where a single
// call costs less, counts with thousands separators, and durations as a person says them.

const CENT = 0.01;
const HUNDRED = 100;

export const usd = (value: number): string => {
  if (value === 0) {
    return "$0";
  }
  if (Math.abs(value) < CENT) {
    return `$${value.toFixed(4)}`;
  }
  if (Math.abs(value) >= HUNDRED) {
    return `$${plainNumber(Math.round(value))}`;
  }
  return `$${value.toFixed(2)}`;
};

/** An axis label in dollars: whole dollars without cents. */
export const usdTick = (value: number): string =>
  Number.isInteger(value) ? `$${plainNumber(value)}` : usd(value);

export const count = (value: number): string => plainNumber(value);

export const compact = (value: number): string =>
  value < 10_000 ? plainNumber(value) : compactNumber(value);

export const percent = (part: number, whole: number): string =>
  whole === 0 ? "—" : `${Math.round((part / whole) * HUNDRED)}%`;

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

export const duration = (ms: number): string => {
  if (ms < MINUTE) {
    return `${Math.max(1, Math.round(ms / SECOND))}s`;
  }
  if (ms < HOUR) {
    const m = Math.floor(ms / MINUTE);
    const s = Math.round((ms % MINUTE) / SECOND);
    return s === 0 ? `${m}m` : `${m}m ${s}s`;
  }
  const h = Math.floor(ms / HOUR);
  return `${h}h ${Math.round((ms % HOUR) / MINUTE)}m`;
};

export const AGENT_NAMES = {
  reader: "Reader",
  story_editor: "Story editor",
  entity_editor: "Entity editor",
  auditor: "Auditor",
} as const;
export type AgentKey = keyof typeof AGENT_NAMES;

export const AGENT_KEYS = Object.keys(AGENT_NAMES) as AgentKey[];

// The agents' series colours, in the reference categorical order (design.md §13.4).
export const AGENT_COLORS: Record<AgentKey, string> = {
  reader: "var(--cs-reader)",
  story_editor: "var(--cs-story)",
  entity_editor: "var(--cs-entity)",
  auditor: "var(--cs-auditor)",
};

const KILOBYTE = 1024;
const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/** A size as a person reads it: "12.4 MB", one decimal under ten units. */
export const bytes = (value: number): string => {
  let size = value;
  let unit = 0;
  while (size >= KILOBYTE && unit < BYTE_UNITS.length - 1) {
    size /= KILOBYTE;
    unit += 1;
  }
  const shown = unit === 0 || size >= 10 ? Math.round(size) : size.toFixed(1);
  return `${shown} ${BYTE_UNITS[unit]}`;
};
