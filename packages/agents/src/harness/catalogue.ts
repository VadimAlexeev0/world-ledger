import type { ProviderId } from "./providers";

// The models the agents may run on, by provider (architecture.md §5). A provider whose replies carry
// no cost gets its price here, so the daily cap counts every turn: a model with no price cannot be
// chosen on such a provider. Adding a model is one entry.

/** How a request reaches the model: OpenAI's Chat Completions, or Anthropic's Messages. */
export type Protocol = "chat" | "messages";

/** US dollars per million tokens. */
export interface Price {
  input: number;
  output: number;
  cacheRead: number;
  // Anthropic charges for writing its cache; others do not.
  cacheWrite?: number;
}

export interface PriceRule {
  base: Price;
  // DeepSeek charges twice as much on weekdays from 01:00 to 04:00 and from 06:00 to 10:00 UTC.
  peak?: Price;
  // Haiku 5.5 charges five times as much for a prompt over 100k tokens, cache included.
  long?: Price;
}

export interface CatalogueModel {
  provider: ProviderId;
  model: string;
  label: string;
  protocol: Protocol;
  // Absent where the provider reports each turn's cost itself.
  price?: PriceRule;
}

const DEEPSEEK_FLASH: PriceRule = {
  // Command Code's list prices (24 Oct 2026); its page gives no peak rate for cache reads, so they
  // are taken to double too.
  base: { input: 0.15, output: 0.6, cacheRead: 0.003 },
  peak: { input: 0.3, output: 1.2, cacheRead: 0.006 },
};

// Anthropic's list prices (20 Oct 2026). A cache write costs 1.25 times input; a cache read a
// tenth (a twentieth on Opus 5.5). Command Code serves the same models; its own rates are taken to
// be Anthropic's until the first week's usage says otherwise (owner, 8 Dec 2026).
const OPUS: PriceRule = {
  base: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
};
const SONNET: PriceRule = {
  base: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
};
const HAIKU: PriceRule = {
  base: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  long: { input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 },
};

export const MODELS: readonly CatalogueModel[] = [
  {
    provider: "commandcode",
    model: "deepseek/deepseek-v4.1-flash",
    label: "DeepSeek V4.1 Flash",
    protocol: "chat",
    price: DEEPSEEK_FLASH,
  },
  {
    provider: "commandcode",
    model: "claude-haiku-5-5",
    label: "Claude Haiku 5.5",
    protocol: "messages",
    price: HAIKU,
  },
  {
    provider: "commandcode",
    model: "claude-sonnet-5-5",
    label: "Claude Sonnet 5.5",
    protocol: "messages",
    price: SONNET,
  },
  {
    provider: "commandcode",
    model: "claude-opus-5-5",
    label: "Claude Opus 5.5",
    protocol: "messages",
    price: OPUS,
  },
  {
    provider: "openrouter",
    model: "meta/muse-spark-1.3-contributor",
    label: "Muse Spark 1.3",
    protocol: "chat",
  },
  {
    provider: "anthropic",
    model: "claude-haiku-5-5",
    label: "Claude Haiku 5.5",
    protocol: "messages",
    price: HAIKU,
  },
  {
    provider: "anthropic",
    model: "claude-sonnet-5-5",
    label: "Claude Sonnet 5.5",
    protocol: "messages",
    price: SONNET,
  },
  {
    provider: "anthropic",
    model: "claude-opus-5-5",
    label: "Claude Opus 5.5",
    protocol: "messages",
    price: OPUS,
  },
];

/** The catalogue's entry for a model on a provider, if it has one. */
export const catalogueModel = (
  provider: string,
  model: string
): CatalogueModel | undefined =>
  MODELS.find((m) => m.provider === provider && m.model === model);

const PEAK_HOURS = new Set([1, 2, 3, 6, 7, 8, 9]);
const SATURDAY = 6;
const LONG_PROMPT = 100_000;
const PER_MILLION = 1_000_000;

const isPeak = (at: Date): boolean => {
  const day = at.getUTCDay();
  return day !== 0 && day !== SATURDAY && PEAK_HOURS.has(at.getUTCHours());
};

export interface Tokens {
  // Uncached input, cache writes excluded.
  input: number;
  cached: number;
  written: number;
  output: number;
}

/** A turn's cost from its tokens, at the rate that applied when it ran. */
export const costOf = (rule: PriceRule, tokens: Tokens, at: Date): number => {
  const prompt = tokens.input + tokens.cached + tokens.written;
  const price =
    (prompt > LONG_PROMPT ? rule.long : undefined) ??
    (isPeak(at) ? rule.peak : undefined) ??
    rule.base;
  return (
    (tokens.input * price.input +
      tokens.cached * price.cacheRead +
      tokens.written * (price.cacheWrite ?? price.input) +
      tokens.output * price.output) /
    PER_MILLION
  );
};
