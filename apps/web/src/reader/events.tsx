import { claimByline, formatWhen } from "@world-ledger/reader/format";
import { isException } from "@world-ledger/reader/standing";
import type { ClaimView } from "@world-ledger/reader/views/base";
import type { EventSection } from "@world-ledger/reader/views/story";

import type { HiddenOnPage } from "./data/console";
import { useNow } from "./data/now";
import { joinParts } from "./detail";
import { Fold } from "./fold";
import { HiddenClaimLine } from "./hidden";
import { StandingGlyph } from "./marks";
import { OwnerMenu } from "./owner-menu";
import { RefLink } from "./peek/ref-link";

const KEY_CLAIMS = 3;
const NONE: HiddenOnPage["claims"] = [];

export const ClaimLine = ({ claim }: { claim: ClaimView }) => (
  <li className="group/claim grid grid-cols-[0.875rem_1fr] gap-x-2">
    <span className="flex h-[1.4em] items-center">
      <StandingGlyph
        standing={claim.standing}
        size={isException(claim.standing) ? 9 : 6}
        className={isException(claim.standing) ? undefined : "text-rd-ink-3"}
      />
    </span>
    <div className="flex min-w-0 items-start gap-2">
      <div className="min-w-0 flex-1">
        <RefLink
          target={{
            type: "claim",
            id: claim.id,
            storyId: claim.storyId,
            eventId: claim.eventId,
          }}
          plain
          className="rd-callout text-rd-ink hover:underline"
        >
          {claim.proposition}
        </RefLink>
        <p className="rd-footnote text-rd-ink-3 mt-0.5">{claimByline(claim)}</p>
      </div>
      <OwnerMenu
        kind="claim"
        id={claim.id}
        what="claim"
        eventId={claim.eventId}
        // Shown on hover where a pointer can hover, so a long list of claims stays quiet.
        className="-mt-0.5 shrink-0 open:opacity-100 focus-within:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover/claim:opacity-100"
      />
    </div>
  </li>
);

/**
 * One event as a section of its story: when and where, the headline, what reports led with. The
 * owner also sees the claims hidden from it, dimmed.
 */
export const EventEntry = ({
  event,
  hiddenClaims = NONE,
}: {
  event: EventSection;
  hiddenClaims?: HiddenOnPage["claims"];
}) => {
  const now = useNow();
  const key = event.claims.filter((c) => c.central).slice(0, KEY_CLAIMS);
  const lead = key.length > 0 ? key : event.claims.slice(0, KEY_CLAIMS);
  const rest = event.claims.filter((c) => !lead.includes(c));
  return (
    <article id={event.id} className="scroll-mt-20">
      <div className="rd-footnote text-rd-ink-3">
        {joinParts([
          formatWhen(event.when, now),
          event.place,
          event.scheduled ? "Scheduled" : null,
        ])}
      </div>
      <div className="mt-1 flex items-start gap-2">
        <h3 className="rd-title-3 min-w-0 flex-1">{event.headline}</h3>
        <OwnerMenu kind="event" id={event.id} what="event" />
      </div>
      <ul className="mt-4 space-y-3">
        {lead.map((c) => (
          <ClaimLine key={c.id} claim={c} />
        ))}
      </ul>
      {rest.length > 0 && (
        <Fold
          label={`${rest.length} more ${rest.length === 1 ? "claim" : "claims"}`}
          className="mt-3"
        >
          <ul className="mt-3 space-y-3">
            {rest.map((c) => (
              <ClaimLine key={c.id} claim={c} />
            ))}
          </ul>
        </Fold>
      )}
      {hiddenClaims.length > 0 && (
        <ul className="mt-3 space-y-3">
          {hiddenClaims.map((c) => (
            <HiddenClaimLine key={c.id} claim={c} />
          ))}
        </ul>
      )}
    </article>
  );
};
