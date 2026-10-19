import { Link } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";
import { ArrowUpRightIcon } from "lucide-react";
import { Fragment } from "react";

import type { AssertionRow, Stance } from "@/lib/api-types";
import { formatDate } from "@/lib/format";
import { blocName, sourceKindNames, stanceNames } from "@/lib/labels";

// How far the speaker behind a quote is identified: by name, or only as "officials" and the like.
const provenanceNames: Record<AssertionRow["provenance"], string> = {
  complete: "",
  partial: "unnamed source",
  broken: "source unknown",
};

const stanceTone: Record<Stance, string> = {
  asserts: "text-foreground",
  supports: "text-trust-confirmed",
  denies: "text-trust-doubtful",
  contextualizes: "text-muted-foreground",
};

export const StanceMark = ({ stance }: { stance: Stance }) => (
  <span className={cn("smallcaps text-[10px]", stanceTone[stance])}>
    {stanceNames[stance]}
  </span>
);

type Hop = AssertionRow["relayChain"][number];

/** "actor → intermediary → outlet": speaker first, relaying outlet last. */
export const RelayChain = ({
  hops,
  outlet,
}: {
  hops: Hop[];
  outlet: string;
}) => {
  // An outlet speaking in its own voice appears once.
  const withOutlet = [...hops, { label: outlet, entityId: null }].filter(
    (hop, i, all) =>
      i === 0 ||
      hop.label.trim().toLowerCase() !== all[i - 1]?.label.trim().toLowerCase()
  );
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1">
      {withOutlet.map((hop, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- relay hops are positional
        <Fragment key={index}>
          {index > 0 ? (
            <span aria-hidden="true" className="text-muted-foreground">
              →
            </span>
          ) : null}
          {hop.entityId ? (
            <Link
              to="/entities/$id"
              params={{ id: hop.entityId }}
              className="underline-offset-2 hover:underline"
            >
              {hop.label}
            </Link>
          ) : (
            <span>{hop.label}</span>
          )}
        </Fragment>
      ))}
      <span className="sr-only">(relay chain)</span>
    </span>
  );
};

/** The verbatim words in their language, with the English beneath when they were translated. */
export const Quote = ({
  span,
  spanEnglish,
  spanLanguage,
}: Pick<AssertionRow, "span" | "spanEnglish" | "spanLanguage">) => (
  <blockquote>
    <p
      lang={spanLanguage ?? undefined}
      dir="auto"
      className="font-display text-[15px] leading-relaxed"
    >
      “{span}”
    </p>
    {spanEnglish && spanEnglish !== span ? (
      <p
        lang="en"
        className="font-display text-muted-foreground mt-1 text-sm leading-relaxed italic"
      >
        {spanEnglish}
      </p>
    ) : null}
  </blockquote>
);

/** One assertion: the verbatim span, then who said it and through whom. */
export const AssertionItem = ({ assertion }: { assertion: AssertionRow }) => {
  // The relay chain usually opens with the speaker; it is then named once.
  const speakerInChain =
    assertion.relayChain[0]?.label.trim().toLowerCase() ===
    assertion.actorLabel.trim().toLowerCase();
  return (
    <li className="border-border border-l-2 py-1 pl-3">
      <Quote
        span={assertion.span}
        spanEnglish={assertion.spanEnglish}
        spanLanguage={assertion.spanLanguage}
      />
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
        <StanceMark stance={assertion.stance} />
        <span aria-hidden="true" className="text-muted-foreground">
          ·
        </span>
        {speakerInChain ? null : (
          <>
            <span className="font-medium">
              {assertion.actorEntityId ? (
                <Link
                  to="/entities/$id"
                  params={{ id: assertion.actorEntityId }}
                  className="underline-offset-2 hover:underline"
                >
                  {assertion.actorLabel}
                </Link>
              ) : (
                assertion.actorLabel
              )}
            </span>
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>
          </>
        )}
        <RelayChain hops={assertion.relayChain} outlet={assertion.sourceName} />
      </div>
      <div className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 font-mono text-[10px]">
        <span>{sourceKindNames[assertion.sourceKind]}</span>
        <span aria-hidden="true">·</span>
        <span>{blocName(assertion.bloc)}</span>
        {assertion.publishedAt ? (
          <>
            <span aria-hidden="true">·</span>
            <time dateTime={assertion.publishedAt.toISOString()}>
              {formatDate(assertion.publishedAt)}
            </time>
          </>
        ) : null}
        {assertion.provenance === "complete" ? null : (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-trust-contested">
              {provenanceNames[assertion.provenance]}
            </span>
          </>
        )}
        <a
          href={assertion.documentUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-foreground inline-flex items-center gap-0.5 underline-offset-2 hover:underline"
        >
          {assertion.documentTitle ?? "Document"}
          <ArrowUpRightIcon aria-hidden="true" className="size-3" />
        </a>
      </div>
    </li>
  );
};
