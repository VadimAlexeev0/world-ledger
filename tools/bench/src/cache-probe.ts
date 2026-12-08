// Does anything make Muse's prompt cache hit reliably? Same long prefix, five calls per strategy.
import { readFileSync } from "node:fs";

import { READER_SYSTEM } from "@world-ledger/agents/reader/prompt";
import { numberedText, splitSentences } from "@world-ledger/domain/sentences";

import { corpusFile, envValue, providerUrl } from "./kit";

const KEY = envValue("OPENROUTER_API_KEY");
const URL = `${providerUrl("openrouter")}/v1/chat/completions`;

// The Mada Masr report the reader benchmark grades (rubrics/mada-masr-troops.json).
const doc = JSON.parse(
  readFileSync(corpusFile("dfc80619-8a62-404b-8663-e09fde07182c"), "utf-8")
) as { body: string };
const opening = numberedText(splitSentences(doc.body));

const call = async (extra: Record<string, unknown>, n: number) => {
  const response = await fetch(URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: "meta/muse-spark-1.3-contributor",
      messages: [
        { role: "system", content: READER_SYSTEM },
        { role: "user", content: opening },
        { role: "user", content: `Probe ${n}: reply with the word ok.` },
      ],
      reasoning: { effort: "minimal" },
      max_tokens: 300,
      usage: { include: true },
      ...extra,
    }),
  });
  const body = (await response.json()) as {
    usage?: {
      prompt_tokens?: number;
      prompt_tokens_details?: { cached_tokens?: number };
      cost?: number;
    };
  };
  return {
    prompt: body.usage?.prompt_tokens ?? 0,
    cached: body.usage?.prompt_tokens_details?.cached_tokens ?? 0,
    cost: body.usage?.cost ?? 0,
    gateway: response.headers.get("cf-aig-cache-status"),
  };
};

const strategies: [string, (i: number) => Record<string, unknown>][] = [
  ["none", () => ({})],
  ["session_id", () => ({ session_id: `probe-${process.pid}` })],
  ["prompt_cache_key", () => ({ prompt_cache_key: `probe-${process.pid}` })],
];

let total = 0;
const ROUNDS = 12;
const hits: Record<string, number> = {};
const rows: Record<string, string[]> = {};
for (let i = 0; i < ROUNDS; i += 1) {
  for (const [name, extra] of strategies) {
    const r = await call(extra(i), i);
    total += r.cost;
    hits[name] = (hits[name] ?? 0) + (r.cached > 0 ? 1 : 0);
    (rows[name] ??= []).push(r.cached > 0 ? "H" : ".");
  }
}
for (const [name] of strategies) {
  console.log(name.padEnd(18), rows[name]?.join(""), `${hits[name]}/${ROUNDS}`);
}
console.log(`total $${total.toFixed(4)}`);
