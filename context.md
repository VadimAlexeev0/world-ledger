# World Ledger: working context

Regenerated from `BASELINE.md` (the confirmed spec, decisions D1–D32). Read that for the why; this file is the map.

## What it is

World Ledger is an autonomous, event-first record of world news.

- Sources in any language are fetched, and their bodies are stored in R2.
- An LLM pipeline extracts verbatim-span claims, resolves entities against Wikidata, and places each occurrence on a canonical event.
- An integrator then writes claims, assertions, competing claims and Current Understanding in one transaction.
- Trust labels are derived by rules from LLM-judged dimensions under an offensive-realist method.
- Readers see a live stream of material updates.
- The system never waits for a human: uncertainty becomes markers, and the owner corrects later.

## Domain language

| Term | Meaning |
| --- | --- |
| Source | Publisher/feed with origin group (independence unit), bloc, kind. Never a credibility score. |
| Document | One captured item; D1 metadata + R2 body. No body = scrape failure, never processed. |
| Mention → Entity | A span referring to a canonical person/org/state/armed group/place/instrument, with aliases and an optional QID. |
| Occurrence | Extraction output (not a ledger record): type, place, time and precision, participants. |
| Event | A ledger record of one occurrence; it has boundary confidence and a trust summary, but no truth score. |
| Event Update | An append-only change record. Only _material_ updates enter the stream. |
| Current Understanding | A projection over the history; each statement cites claim IDs. |
| Event Link | A typed, directed edge between events, with a rationale and confidence. |
| Topic | A broad ongoing subject that contains events. |
| Claim | A proposition scoped to one event, with modality and optional high-impact kind. |
| Assertion | An actor, via a document and relay chain, asserting, supporting, denying or contextualizing a claim; it carries a verified verbatim span. |
| Competing Claim | A claim related to another by `contradicts`/`competes`/`refines`. Never resolved away. |
| Thesis | A durable proposition across events; it aggregates claims. |
| Assessment | Versioned dimensions, incentives and rationale. Rules derive the label. |
| Trust Label | confirmed, corroborated, contested, unverified, doubtful. |
| Uncertainty Marker | Something decided without confidence; it goes to the admin queue and the daily digest. |
| Correction | An owner fix (merge, split, label override, entity fix, marker resolve/dismiss), append-only with attribution. |
| Integration Receipt | Proof that one set of reporting was integrated into an event; it stores the plan's side effects so they replay after a crash. |

Avoid these terms: story/cluster, fact (as a record type), truth score, bias score.

## Map

```
apps/web        TanStack Start reader + admin console
apps/native     Expo reader (parity: stream, event, claim, thesis, entity, topics)
apps/server     Hono: Better Auth, oRPC (/rpc), /feed WebSocket proxy
apps/pipeline   cron ingest, queues, ProcessDocument + EvalRun workflows,
                CreationGate / EventIntegrator / FeedHub DOs, tasks (assess, thesis), corrections, digest
packages/api    oRPC routers: ledger.* (reader), admin.* (owner)
packages/db     Drizzle schema (auth, app, ingest, ledger, eval), migrations, D1 limits (IN_LIST_CHUNK)
packages/ledger pure domain: taxonomy, span verifier, extraction verify, write plan, trust rules
packages/llm    Anthropic client (via AI Gateway), stage config, prompts
packages/evals  scorers
packages/infra  alchemy.run.ts: all Cloudflare resources; stages dev_<user>, canary, prod
```

Pipeline flow:

1. Ingest: cron → discover → fetch queue → capture.
2. ProcessDocument: triage → extract (spans verified) → resolve → match → gate (create) → handoff.
3. EventIntegrator (debounced, serialized with corrections): plan → validate → one D1 batch with receipt → replayable effects.
4. Follow-up tasks: assess_claim and match_thesis/assess_thesis, followed by a FeedHub ping.
5. Every cron also settles stuck documents (processing timeout, backlog expiry, exhausted fetches).

## Commands

- Node: `source ~/.nvm/nvm.sh && nvm use 24.22.0`. This is WSL, so never use Windows binaries.
- Local stack: `cd packages/infra && pnpm exec alchemy dev`. Web runs on 3001, the server on 3000 and the pipeline on 3002. Run it from a background shell with `< /dev/null`.
- Deploy: `pnpm exec alchemy deploy --stage canary` (or `prod`) from `packages/infra`.
- Migrations: `cd packages/db && pnpm drizzle-kit generate --name <name>`. Canary holds data, so migrations are incremental. drizzle-kit misses partial-index changes and NOT NULL columns need defaults, so read the generated SQL.
- Quality: `pnpm dlx ultracite fix`, `pnpm check-types`, and `pnpm -r test`.
- Model key: `ANTHROPIC_API_KEY` in `packages/infra/.env`. Without it, ingest runs but no LLM processing starts.
- Daily spend cap: `DAILY_BUDGET_USD`, default 20. Live processing is an admin-console setting, not an env var.
