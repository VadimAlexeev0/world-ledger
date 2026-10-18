import {
  assertion,
  claim,
  event,
  eventDocument,
  extraction,
  mention,
} from "@world-ledger/db/schema/ledger";
import type { VerifiedExtraction } from "@world-ledger/ledger/extraction";
import { placementSchema } from "@world-ledger/ledger/stages";
import {
  TRUST_RULES_VERSION,
  clampCorroboration,
  deriveTrustLabel,
} from "@world-ledger/ledger/trust";
import {
  PLACE_PROMPT_VERSION,
  PLACE_SYSTEM,
  buildPlacePrompt,
} from "@world-ledger/llm/prompts/place";
import { WorkflowEntrypoint } from "cloudflare:workers";
import type { WorkflowEvent, WorkflowStep } from "cloudflare:workers";
import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";

import { fetchArticle } from "../ingest/capture";
import { fetchFeed } from "../ingest/discover";
import { parseFeed } from "../ingest/feed";
import { createRenderPage } from "../ingest/render-page";
import { sha256 } from "../ingest/url";
import { replanEvent } from "../ledger/integrate";
import {
  findEventCandidates,
  loadEventCandidates,
  occurrenceForMatch,
} from "../process/candidates";
import { loadBody, loadDocument } from "../process/document";
import { runExtraction } from "../process/extract";
import { participantEntityIds } from "../process/match";
import { judgeTriage } from "../process/triage";
import { errorMessage } from "../refusal";
import { createServices } from "../services";
import { judgeClaims, loadBasis } from "../tasks/assess";
import type { ClaimBasis } from "../tasks/assess";
import type { TrialParams, TrialVariant } from "./trial-params";

// Tuning trials (§6.9): run one stage under named variants on chosen inputs and keep every
// output in R2 for side-by-side reading. Nothing is written to the ledger, and each call is
// tagged in llm_call (prompt version "<version>+trial-<name>-<variant>") for its cost.

const DEFAULT_BATCH = 8;
// Existing claims shown per candidate event in a placement trial, most backed first.
const PLACE_CLAIMS_PER_EVENT = 40;

const PROBE_HEAD_CHARS = 800;
const PROBE_TAIL_CHARS = 300;
const PROBE_SAMPLE_ITEMS = 8;
const KEY_HASH_CHARS = 16;

// URLs are hashed into keys; the output carries the URL itself.
const trialKey = async (params: TrialParams, variant: string, id: string) => {
  const name = params.kind === "fetch" ? await sha256(id) : id;
  return `trials/${params.name}/${variant}/${name.slice(0, params.kind === "fetch" ? KEY_HASH_CHARS : undefined)}.json`;
};

const RETRY = {
  retries: { limit: 1, delay: "30 seconds", backoff: "constant" },
  timeout: "15 minutes",
} as const;

export class TrialRun extends WorkflowEntrypoint<Env, TrialParams> {
  async run(
    workflowEvent: Readonly<WorkflowEvent<TrialParams>>,
    step: WorkflowStep
  ) {
    const params = workflowEvent.payload;
    let done = 0;
    for (const id of params.ids) {
      for (const variant of params.variants) {
        // oxlint-disable-next-line no-await-in-loop -- one input and variant at a time keeps trial cost visible
        const ok = await step.do(`${variant.name}:${id}`, RETRY, async () => {
          try {
            const result = await this.runOne(params, variant, id);
            await this.env.DOCUMENTS.put(
              await trialKey(params, variant.name, id),
              JSON.stringify(result)
            );
            return true;
          } catch (error) {
            await this.env.DOCUMENTS.put(
              await trialKey(params, variant.name, id),
              JSON.stringify({ url: id, error: errorMessage(error) })
            );
            return false;
          }
        });
        done += ok ? 1 : 0;
      }
    }
    return { done };
  }

  private runOne(params: TrialParams, variant: TrialVariant, id: string) {
    if (params.kind === "triage") {
      return this.triage(params, variant, id);
    }
    if (params.kind === "extract") {
      return this.extract(params, variant, id);
    }
    if (params.kind === "place") {
      return this.place(params, variant, id);
    }
    if (params.kind === "fetch") {
      return this.probe(variant, id);
    }
    if (params.kind === "integrate") {
      return replanEvent(createServices(this.env), id, {
        effort: variant.effort,
        promptTag: `trial-${params.name}-${variant.name}`,
      });
    }
    return this.assess(params, variant, id);
  }

  // Source vetting: what the capture path gets from a candidate feed or article on Cloudflare.
  private async probe(variant: TrialVariant, url: string) {
    const mode = variant.mode ?? "direct";
    const renderPage = createRenderPage(this.env.BROWSER);
    if (variant.feed) {
      const xml =
        mode === "browser" ? await renderPage(url) : await fetchFeed(url);
      const items = parseFeed(xml);
      return {
        url,
        mode,
        items: items.length,
        sample: items.slice(0, PROBE_SAMPLE_ITEMS),
        head: items.length === 0 ? xml.slice(0, PROBE_HEAD_CHARS) : null,
      };
    }
    const article = await fetchArticle(url, mode, renderPage);
    return {
      url,
      mode,
      title: article.title,
      byline: article.byline,
      language: article.language,
      chars: article.text.length,
      head: article.text.slice(0, PROBE_HEAD_CHARS),
      tail: article.text.slice(-PROBE_TAIL_CHARS),
    };
  }

  // Funnel measurement: what triage would pass among documents waiting unprocessed.
  private async triage(
    params: TrialParams,
    variant: TrialVariant,
    documentId: string
  ) {
    const services = createServices(this.env);
    const doc = await loadDocument(services, documentId);
    if (!doc?.bodyKey) {
      throw new Error("Document has no body");
    }
    const text = await loadBody(this.env, doc.bodyKey);
    return {
      document: { id: doc.id, source: doc.sourceName, title: doc.title },
      chars: text.length,
      triage: await judgeTriage(
        services,
        doc,
        text,
        `trial-${params.name}-${variant.name}`
      ),
    };
  }

  // Re-architecture trial: one call places a document's occurrences and links its claims. The
  // stored extraction is replayed against the ledger as if it arrived now, so events and claims
  // that only this document backs are hidden; the live placement is kept beside each decision.
  private async place(
    params: TrialParams,
    variant: TrialVariant,
    documentId: string
  ) {
    const services = createServices(this.env);
    const { db } = services;
    const doc = await loadDocument(services, documentId);
    const [stored] = await db
      .select({ output: extraction.output })
      .from(extraction)
      .where(eq(extraction.documentId, documentId))
      .limit(1);
    const ex = stored?.output as VerifiedExtraction | undefined;
    if (!(doc && ex) || ex.occurrences.length === 0) {
      throw new Error("Document has no extraction");
    }
    const mentions = await db
      .select({ surface: mention.surface, entityId: mention.entityId })
      .from(mention)
      .where(eq(mention.documentId, documentId));
    const bySurface = new Map(mentions.map((m) => [m.surface, m.entityId]));
    const resolution = Object.fromEntries(
      ex.mentions.flatMap((m) => {
        const entityId = bySurface.get(m.surface);
        return entityId ? [[m.key, entityId]] : [];
      })
    );
    const publishedAt = doc.publishedAt ?? new Date();
    const occurrences = await Promise.all(
      ex.occurrences.map(async (o) => {
        const ids = await findEventCandidates(
          services,
          ex,
          o,
          participantEntityIds(ex, o.key, resolution),
          publishedAt
        );
        const shared =
          ids.length > 0
            ? await db
                .selectDistinct({ eventId: eventDocument.eventId })
                .from(eventDocument)
                .where(
                  and(
                    inArray(eventDocument.eventId, ids),
                    ne(eventDocument.documentId, documentId)
                  )
                )
            : [];
        const visible = new Set(shared.map((r) => r.eventId));
        const candidates = await loadEventCandidates(
          services,
          ids.filter((id) => visible.has(id))
        );
        const withClaims = await Promise.all(
          candidates.map(async (c) => ({
            ...c,
            claims: await db
              .select({ id: claim.id, proposition: claim.proposition })
              .from(claim)
              .where(
                and(
                  eq(claim.eventId, c.id),
                  isNull(claim.supersededBy),
                  sql`exists (select 1 from ${assertion} where ${assertion.claimId} = ${claim.id} and ${assertion.documentId} != ${documentId})`
                )
              )
              .orderBy(desc(claim.assertionCount))
              .limit(PLACE_CLAIMS_PER_EVENT),
          }))
        );
        return {
          occurrence: occurrenceForMatch(ex, o),
          claims: ex.claims
            .filter((c) => c.occurrence === o.key)
            .map((c) => ({ key: c.key, proposition: c.proposition })),
          candidates: withClaims,
        };
      })
    );
    const [firstOccurrence, ...otherOccurrences] = ex.occurrences.map(
      (o) => o.key
    );
    const [firstClaim, ...otherClaims] = ex.claims.map((c) => c.key);
    if (!(firstOccurrence && firstClaim)) {
      throw new Error("Extraction has no claims");
    }
    const placement = await services.llm.run({
      stage: "place",
      promptVersion: `${PLACE_PROMPT_VERSION}+trial-${params.name}-${variant.name}`,
      system: PLACE_SYSTEM,
      prompt: buildPlacePrompt({
        sourceName: doc.sourceName,
        publishedAt: doc.publishedAt,
        occurrences,
      }),
      schema: placementSchema(
        [firstOccurrence, ...otherOccurrences],
        [firstClaim, ...otherClaims]
      ),
      refId: documentId,
      effort: variant.effort,
    });
    // What live matching and integration did with the same document.
    const [placed, own] = await Promise.all([
      db
        .select({
          eventId: eventDocument.eventId,
          occurrenceKey: eventDocument.occurrenceKey,
        })
        .from(eventDocument)
        .where(eq(eventDocument.documentId, documentId)),
      db
        .select({
          claimId: assertion.claimId,
          span: assertion.span,
          proposition: claim.proposition,
          others: sql<number>`(select count(*) from ${assertion} a2 where a2.claim_id = ${assertion.claimId} and a2.document_id != ${documentId})`,
        })
        .from(assertion)
        .innerJoin(claim, eq(claim.id, assertion.claimId))
        .where(eq(assertion.documentId, documentId)),
    ]);
    return {
      document: { id: doc.id, source: doc.sourceName, title: doc.title },
      placement,
      candidates: occurrences.map((o) => ({
        occurrence: o.occurrence.key,
        background: o.occurrence.background,
        summary: o.occurrence.summary,
        events: o.candidates.map((c) => ({
          id: c.id,
          title: c.title,
          claims: c.claims,
        })),
      })),
      live: {
        placed,
        claims: ex.claims.map((c) => {
          const spans = new Set(c.assertions.map((a) => a.span));
          const match = own.find((a) => spans.has(a.span));
          return {
            key: c.key,
            proposition: c.proposition,
            claimId: match?.claimId ?? null,
            liveProposition: match?.proposition ?? null,
            sharedWithOthers: (match?.others ?? 0) > 0,
          };
        }),
      },
    };
  }

  private async extract(
    params: TrialParams,
    variant: TrialVariant,
    documentId: string
  ) {
    const services = createServices(this.env);
    const doc = await loadDocument(services, documentId);
    if (!doc?.bodyKey) {
      throw new Error("Document has no body");
    }
    const report = await runExtraction(
      services,
      doc,
      await loadBody(this.env, doc.bodyKey),
      {
        effort: variant.effort,
        promptTag: `trial-${params.name}-${variant.name}`,
      }
    );
    return {
      document: { id: doc.id, source: doc.sourceName, title: doc.title },
      spansTotal: report.spansTotal,
      spansDropped: report.spansDropped,
      extraction: report.extraction,
    };
  }

  private async assess(
    params: TrialParams,
    variant: TrialVariant,
    eventId: string
  ) {
    const services = createServices(this.env);
    const { db } = services;
    const [current] = await db
      .select({ title: event.title, summary: event.summary })
      .from(event)
      .where(eq(event.id, eventId))
      .limit(1);
    if (!current) {
      throw new Error("Event does not exist");
    }
    const claims = await db
      .select({ id: claim.id })
      .from(claim)
      .where(and(eq(claim.eventId, eventId), isNull(claim.supersededBy)));
    const loaded = await Promise.all(
      claims.map((c) => loadBasis(services, c.id, { force: true }))
    );
    const bases = loaded.filter((b): b is ClaimBasis => b !== null);
    const size = variant.batch ?? DEFAULT_BATCH;
    const results = [];
    for (let i = 0; i < bases.length; i += size) {
      const batch = bases.slice(i, i + size);
      // oxlint-disable-next-line no-await-in-loop -- batches in turn, as the live stage runs them
      const judged = await judgeClaims(
        services,
        { eventId, ...current },
        batch,
        {
          effort: variant.effort,
          promptTag: `trial-${params.name}-${variant.name}`,
        }
      );
      for (const basis of batch) {
        const output = judged.get(basis.claim.id);
        const backing = basis.assertions.filter(
          (a) => a.stance === "asserts" || a.stance === "supports"
        );
        results.push({
          claimId: basis.claim.id,
          proposition: basis.claim.proposition,
          liveLabel: basis.claim.trustLabel,
          label: output
            ? deriveTrustLabel({
                ...output.dimensions,
                independent_corroboration: clampCorroboration(
                  output.dimensions.independent_corroboration,
                  backing,
                  output.dimensions.self_attested
                ),
                provenance_health: "complete",
              })
            : null,
          output: output ?? null,
        });
      }
    }
    return {
      event: { id: eventId, ...current },
      rules: TRUST_RULES_VERSION,
      results,
    };
  }
}
