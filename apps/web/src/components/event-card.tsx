import { Link } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";
import type { ReactNode } from "react";

import type { EventCardData } from "@/lib/api-types";
import { countryName, formatCount, formatEventTime } from "@/lib/format";
import { useFamilyName } from "@/lib/use-meta";

import { TrustSummary } from "./trust-badge";

const filterLink = "underline-offset-2 hover:text-foreground hover:underline";

export const ImpactMark = ({ impact }: { impact: EventCardData["impact"] }) => (
  <span
    className={cn(
      "uppercase",
      (impact === "high" || impact === "critical") && "text-press font-medium"
    )}
  >
    {impact} impact
  </span>
);

const FamilyLink = ({ family }: { family: string }) => {
  const name = useFamilyName(family);
  return (
    <Link to="/" search={{ family }} className={filterLink}>
      {name}
    </Link>
  );
};

/** An event as it appears in lists: a ruled block with serif title and mono metadata. */
const EventCard = ({
  event,
  className,
  headingLevel = "h3",
  extra,
}: {
  event: EventCardData;
  className?: string;
  headingLevel?: "h2" | "h3";
  extra?: ReactNode;
}) => {
  const Heading = headingLevel;
  const place = [event.placeName, countryName(event.country)]
    .filter(Boolean)
    .join(", ");
  return (
    <article className={cn("group/event", className)}>
      <Heading className="font-display text-lg leading-snug font-semibold text-pretty">
        <Link
          to="/events/$id"
          params={{ id: event.id }}
          className="decoration-1 underline-offset-[3px] group-hover/event:underline"
        >
          {event.title}
        </Link>
      </Heading>
      <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px]">
        <time dateTime={event.timeStart.toISOString()}>
          {formatEventTime(event.timeStart, event.timePrecision)}
        </time>
        {place ? (
          <>
            <span aria-hidden="true">·</span>
            {event.country ? (
              <Link
                to="/"
                search={{ country: event.country }}
                className={filterLink}
              >
                {place}
              </Link>
            ) : (
              <span>{place}</span>
            )}
          </>
        ) : null}
        <span aria-hidden="true">·</span>
        <FamilyLink family={event.family} />
        <span aria-hidden="true">·</span>
        <ImpactMark impact={event.impact} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        <TrustSummary summary={event.trustSummary} />
        <span className="text-muted-foreground font-mono text-[11px]">
          {formatCount(event.documentCount)} docs ·{" "}
          {formatCount(event.originGroupCount)} origins
        </span>
        {extra}
      </div>
    </article>
  );
};

export default EventCard;
