import { standingNames, standings } from "@world-ledger/reader/standing";
import type { Standing } from "@world-ledger/reader/standing";
import type { ClaimView, Evidence } from "@world-ledger/reader/views";
import { blocName } from "@world-ledger/reader/vocabulary";
import { cn } from "@world-ledger/ui/lib/utils";
import { ArrowUpRightIcon } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { StandingGlyph, isAlarm, sourceNames } from "./marks";
import { quoted } from "./tiles/text-tiles";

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

/** A row on the two-column grid: what it is on the left, what it says on the right. */
export const Row = ({
  lead,
  children,
  wide = "9rem",
  className,
}: {
  lead?: ReactNode;
  children: ReactNode;
  wide?: string;
  className?: string;
}) => (
  <li
    className={cn("grid gap-x-8 py-5", className)}
    style={{
      gridTemplateColumns:
        lead === undefined ? "minmax(0,1fr)" : `${wide} minmax(0,1fr)`,
    }}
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
const SEPARATOR = "\u00A0· ";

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
  className,
}: {
  standing?: Standing;
  parts: readonly (string | null | undefined)[];
  spelled?: boolean;
  className?: string;
}) => {
  const rest = parts.filter(Boolean);
  const word =
    standing && (spelled || isAlarm(standing) || rest.length === 0)
      ? standingNames[standing]
      : null;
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
  const outletNames = new Set(claim.sources.map((s) => s.name));
  const parties = claim.asserters
    .map((p) => p.label)
    .filter((label) => !outletNames.has(label))
    .slice(0, 2);
  const denied =
    claim.deniers.length > 0
      ? `denied by ${claim.deniers.map((d) => d.label).join(", ")}`
      : null;
  return (
    <MetaLine
      standing={claim.standing}
      parts={[parties.join(", "), sourceNames(claim.sources, 2), denied]}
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
  const text =
    original || !evidence.translation ? evidence.quote : evidence.translation;
  return (
    <figure className={cn("border-rd-hair-2 border-l-2 pl-4", className)}>
      <blockquote className="rd-callout text-rd-ink-2">
        {quoted(text)}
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
        </a>
      </figcaption>
    </figure>
  );
};

/** What the glyphs mean, once, at the foot of a detail view. */
export const StandingKey = ({ className }: { className?: string }) => (
  <ul
    className={cn(
      "rd-footnote text-rd-ink-3 flex flex-wrap gap-x-5 gap-y-1",
      className
    )}
  >
    {standings.map((s) => (
      <li key={s} className="inline-flex items-center gap-1.5">
        <StandingGlyph standing={s} size={8} labelled={false} />
        {standingNames[s]}
      </li>
    ))}
  </ul>
);
