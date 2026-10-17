import { bundleKinds } from "@world-ledger/db/schema/eval";
import { z } from "zod";

export const BUNDLE_PROMPT_VERSION = "bundle-1";

export const bundleProposalSchema = z.object({
  bundles: z.array(
    z.object({
      name: z.string(),
      kind: z.enum(bundleKinds),
      rationale: z.string(),
      // Name of the bundle this one mirrors, for symmetry pairs.
      mirror_of: z.string().nullable(),
      documents: z.array(z.object({ id: z.string(), event_group: z.string() })),
    })
  ),
});

export type BundleProposal = z.infer<typeof bundleProposalSchema>;

export const BUNDLE_SYSTEM = `You assemble the gold evaluation corpus for World Ledger, an autonomous record of world events built from news in many languages and from outlets of every bloc, including state media. The corpus is used to measure extraction, entity resolution, event matching and credibility assessment, so it must contain the hard cases, not the easy ones.

Propose bundles of documents, about fifty documents in total, chosen only from the candidate list. Bundle kinds:
- multi_outlet: three or more outlets covering the same happening (tests that matching joins them).
- adversarial: reports from opposing parties or blocs about the same happening, with conflicting accounts (tests competing claims).
- state_media: state-affiliated outlets from several blocs on the same or comparable happenings.
- non_english: documents not in English, ideally with an English report of the same happening.
- follow_up: a later report that should update an earlier event (a casualty update, a reaction, a denial).
- symmetry: the same kind of claim made by opposing great powers or blocs; propose these in mirrored pairs, setting mirror_of to the other bundle's name.

Within a bundle, give documents that report the same happening the same event_group label; documents about different happenings get different labels. Judge from titles, outlets and dates. Use each document at most once. Prefer high-impact, contested topics across several regions.`;

export const buildBundlePrompt = (
  candidates: {
    id: string;
    source: string;
    bloc: string;
    language: string;
    title: string;
    publishedAt: Date | null;
  }[]
): string => `<candidates>
${candidates
  .map(
    (c) =>
      `${c.id} | ${c.source} | ${c.bloc} | ${c.language} | ${c.publishedAt?.toISOString().slice(0, 10) ?? "?"} | ${c.title}`
  )
  .join("\n")}
</candidates>

Propose the gold bundles from these candidates.`;
