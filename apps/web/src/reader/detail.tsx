import { claimParties, quoted, sourceNames } from "@world-ledger/reader/format";
import {
  isAlarm,
  standingNames,
  standings,
} from "@world-ledger/reader/standing";
import type { Standing } from "@world-ledger/reader/standing";
import type { ClaimView, Evidence } from "@world-ledger/reader/views/base";
import { blocName } from "@world-ledger/reader/vocabulary";
import { cn } from "@world-ledger/ui/lib/utils";
import { ArrowUpRightIcon } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { StandingGlyph } from "./marks";
import { OwnerMenu } from "./owner-menu";
import { openWhy } from "./why/open";

// The shared language of sheets and peeks: an eyebrow, a title, rows on one grid, quotes set off by
// a rule, and colour only in the standing glyphs. Links rest in grey and turn blue under the
// pointer, so nothing competes with the content until the reader reaches for it.

export const Eyebrow = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => (
  <div className={cn("rd-footnote text-rd-ink-3 font-medium", className)}>
    {children}
  </div>
);

/** Rows divided by hairlines. */
export const Rows = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => (
  <ul
    className={cn("divide-rd-hair border-rd-hair divide-y border-y", className)}
  >
    {children}
  </ul>
);

/**
 * A row on the two-column grid: what it is on the left (9rem, or 11rem when `wide`), what it says
 * on the right. On a phone the lead sits above.
 */
export const Row = ({
  lead,
  children,
  wide = false,
  className,
}: {
  lead?: ReactNode;
  children: ReactNode;
  wide?: boolean;
  className?: string;
}) => (
  <li
    className={cn("rd-row", wide && "[--rd-row-lead:11rem]", className)}
    data-lead={lead === undefined ? undefined : ""}
  >
    {lead !== undefined && <div className="min-w-0">{lead}</div>}
    <div className="min-w-0">{children}</div>
  </li>
);

const QUIET_LINK =
  "rd-focus text-rd-ink-3 hover:text-rd-accent rounded transition-colors";

/** The standing as a glyph, and as a word where it calls for attention or stands alone. */
export const StandingMark = ({
  standing,
  spelled = false,
}: {
  standing: Standing;
  spelled?: boolean;
}) => {
  const word = spelled || isAlarm(standing);
  return (
    <span className="text-rd-ink-2 inline-flex items-center gap-1.5">
      <StandingGlyph standing={standing} size={8} labelled={!word} />
      {word && standingNames[standing]}
    </span>
  );
};

// Parts joined so a line can only break after a separator, never before one.
const SEPARATOR = " · ";

export const joinParts = (
  parts: readonly (string | null | undefined)[]
): string => parts.filter(Boolean).join(SEPARATOR);

/**
 * A line of facts about a record, led by its standing glyph. The standing is spelled out where it
 * calls for attention, or where nothing else follows the glyph.
 */
export const MetaLine = ({
  standing,
  parts,
  spelled = false,
  why,
  className,
}: {
  standing?: Standing;
  parts: readonly (string | null | undefined)[];
  spelled?: boolean;
  // A claim's ID: its standing opens "why this label".
  why?: string;
  className?: string;
}) => {
  const rest = parts.filter(Boolean);
  const word =
    standing && (spelled || isAlarm(standing) || rest.length === 0)
      ? standingNames[standing]
      : null;
  if (standing && why) {
    return (
      <p className={cn("rd-footnote text-rd-ink-3", className)}>
        <button
          type="button"
          onClick={() => openWhy(why)}
          aria-label={`Why this label: ${standingNames[standing]}`}
          className="rd-focus hover:text-rd-ink -mx-1 -my-0.5 rounded px-1 py-0.5 hover:underline"
        >
          <StandingGlyph
            standing={standing}
            size={8}
            labelled={false}
            className="mr-1.5 -translate-y-px"
          />
          {word ?? <span className="sr-only">{standingNames[standing]}</span>}
        </button>
        {word && rest.length > 0 ? " · " : null}
        {joinParts(rest)}
      </p>
    );
  }
  return (
    <p className={cn("rd-footnote text-rd-ink-3", className)}>
      {standing && (
        <StandingGlyph
          standing={standing}
          size={8}
          labelled={!word}
          className="mr-1.5 -translate-y-px"
        />
      )}
      {joinParts([word, ...rest])}
    </p>
  );
};

/** Who asserts a claim and who reports it, led by its standing; outlets are never named twice. */
export const ClaimMeta = ({
  claim,
  className,
}: {
  claim: ClaimView;
  className?: string;
}) => {
  const denied =
    claim.deniers.length > 0
      ? `denied by ${claim.deniers.map((d) => d.label).join(", ")}`
      : null;
  return (
    <MetaLine
      standing={claim.standing}
      why={claim.id}
      parts={[
        claimParties(claim).join(", "),
        sourceNames(claim.sources, 2),
        denied,
      ]}
      className={className}
    />
  );
};

/** One source's words, set off by a rule, with where they appeared and a way out. */
export const QuoteLine = ({
  evidence,
  showSpeaker = true,
  className,
}: {
  evidence: Evidence;
  // Off where the speaker is already named beside the quote.
  showSpeaker?: boolean;
  className?: string;
}) => {
  const [original, setOriginal] = useState(false);
  const outlet = evidence.source.name;
  const speaker =
    showSpeaker && evidence.party.label !== outlet
      ? evidence.party.label
      : null;
  const showOriginal = original || !evidence.translation;
  return (
    <figure
      className={cn("group/quote border-rd-hair-2 border-l-2 pl-4", className)}
    >
      <blockquote
        className="rd-callout text-rd-ink-2"
        dir="auto"
        lang={showOriginal ? (evidence.language ?? undefined) : "en"}
      >
        {quoted(
          showOriginal
            ? evidence.quote
            : (evidence.translation ?? evidence.quote)
        )}
      </blockquote>
      <figcaption className="rd-footnote text-rd-ink-3 mt-1.5">
        {joinParts([speaker, `${outlet}, ${blocName(evidence.source.bloc)}`])}
        {evidence.translation && (
          <>
            {SEPARATOR}
            <button
              type="button"
              onClick={() => setOriginal((v) => !v)}
              className={QUIET_LINK}
            >
              {original ? "Translation" : "Original"}
            </button>
          </>
        )}
        {SEPARATOR}
        <a
          href={evidence.url}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(
            QUIET_LINK,
            "inline-flex items-center whitespace-nowrap"
          )}
        >
          Source
          <ArrowUpRightIcon className="size-3" aria-hidden="true" />
          <span className="sr-only">: {outlet}, opens in a new tab</span>
        </a>
        <OwnerMenu
          kind="assertion"
          id={evidence.assertionId}
          what="account"
          speaker={evidence.party.label}
          className="ml-1 align-middle open:opacity-100 focus-within:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover/quote:opacity-100"
        />
      </figcaption>
    </figure>
  );
};

/** What the glyphs mean, once, at the foot of a detail view. */
/** A key to the glyphs: the five standings, and "not yet judged" when the sheet shows it. */
export const StandingKey = ({
  className,
  unjudged = false,
}: {
  className?: string;
  unjudged?: boolean;
}) => (
  <ul
    className={cn(
      "rd-footnote text-rd-ink-3 flex flex-wrap gap-x-5 gap-y-1",
      className
    )}
  >
    {standings
      .filter((s) => unjudged || s !== "unjudged")
      .map((s) => (
        <li key={s} className="inline-flex items-center gap-1.5">
          <StandingGlyph standing={s} size={8} labelled={false} />
          {standingNames[s]}
        </li>
      ))}
  </ul>
);

/** A neutral chip: "Hidden", "Deleted", or "Flagged" on a relation of a new type. */
export const Chip = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => (
  <span
    className={cn(
      "rd-footnote bg-rd-inset text-rd-ink-2 inline-flex shrink-0 items-center rounded-full px-2 py-0.5 font-medium",
      className
    )}
  >
    {children}
  </span>
);
