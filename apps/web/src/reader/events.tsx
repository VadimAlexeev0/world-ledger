import type { ClaimView, EventSection } from "@world-ledger/reader/views";
import { ChevronDownIcon } from "lucide-react";

import { reader } from "./data";
import { formatWhen } from "./format";
import { StandingGlyph, claimByline, isException } from "./marks";
import { RefLink } from "./peek";

const KEY_CLAIMS = 3;

export const ClaimLine = ({ claim }: { claim: ClaimView }) => (
  <li className="grid grid-cols-[0.875rem_1fr] gap-x-2">
    <span className="flex h-[1.4em] items-center">
      <StandingGlyph
        standing={claim.standing}
        size={isException(claim.standing) ? 9 : 6}
        className={isException(claim.standing) ? undefined : "text-rd-ink-3"}
      />
    </span>
    <div className="min-w-0">
      <RefLink
        target={{ type: "claim", id: claim.id }}
        plain
        className="rd-callout text-rd-ink hover:underline"
      >
        {claim.proposition}
      </RefLink>
      <p className="rd-footnote text-rd-ink-3 mt-0.5">{claimByline(claim)}</p>
    </div>
  </li>
);

/** One event as a section of its story: when and where, the headline, what reports led with. */
export const EventEntry = ({ event }: { event: EventSection }) => {
  const key = event.claims.filter((c) => c.central).slice(0, KEY_CLAIMS);
  const lead = key.length > 0 ? key : event.claims.slice(0, KEY_CLAIMS);
  const rest = event.claims.filter((c) => !lead.includes(c));
  return (
    <article id={event.id} className="scroll-mt-20">
      <div className="rd-footnote text-rd-ink-3">
        {formatWhen(event.when, reader.now)}
        {event.place ? ` · ${event.place}` : ""}
      </div>
      <h3 className="rd-title-3 mt-1">{event.headline}</h3>
      <ul className="mt-4 space-y-3">
        {lead.map((c) => (
          <ClaimLine key={c.id} claim={c} />
        ))}
      </ul>
      {rest.length > 0 && (
        <details className="group mt-3">
          <summary className="rd-footnote text-rd-accent rd-focus inline-flex cursor-pointer list-none items-center gap-1 rounded hover:underline [&::-webkit-details-marker]:hidden">
            {rest.length} more {rest.length === 1 ? "claim" : "claims"}
            <ChevronDownIcon
              className="size-3.5 transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <ul className="mt-3 space-y-3">
            {rest.map((c) => (
              <ClaimLine key={c.id} claim={c} />
            ))}
          </ul>
        </details>
      )}
    </article>
  );
};
