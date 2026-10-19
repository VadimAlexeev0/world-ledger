import { Link } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";
import type { ReactNode } from "react";

import type { EventCardData } from "@/lib/api-types";
import { countryName, formatEventTime, plural } from "@/lib/format";
import { useFamilyName } from "@/lib/use-meta";

import { CoverageLine } from "./coverage";
import { TrustDot } from "./trust-badge";

const filterLink = "underline-offset-2 hover:text-foreground hover:underline";

export const ImpactMark = ({ impact }: { impact: EventCardData["impact"] }) => {
  if (impact !== "high" && impact !== "critical") {
    return null;
  }
  return (
    <span className="text-press font-medium">
      {impact === "critical" ? "Critical" : "High impact"}
    </span>
  );
};

const FamilyLink = ({ family }: { family: string }) => {
  const name = useFamilyName(family);
  return (
    <Link to="/" search={{ family }} className={filterLink}>
      {name}
    </Link>
  );
};

/** Family · place · time · impact, the line above an event's title. */
export const EventKicker = ({
  event,
  className,
}: {
  event: EventCardData;
  className?: string;
}) => {
  const place = [event.placeName, countryName(event.country)]
    .filter(Boolean)
    .join(", ");
  return (
    <p
      className={cn(
        "text-muted-foreground flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px]",
        className
      )}
    >
      <span className="smallcaps text-[10px]">
        <FamilyLink family={event.family} />
      </span>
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
      <time dateTime={event.timeStart.toISOString()}>
        {event.scheduled ? "Expected " : null}
        {formatEventTime(event.timeStart, event.timePrecision)}
      </time>
      {event.background ? (
        <>
          <span aria-hidden="true">·</span>
          <span title="Known only from later reports that recall it">
            From later reports
          </span>
        </>
      ) : null}
      {event.impact === "high" || event.impact === "critical" ? (
        <>
          <span aria-hidden="true">·</span>
          <ImpactMark impact={event.impact} />
        </>
      ) : null}
    </p>
  );
};

/** Disputes are what a reader most needs to know before trusting a headline; the rest waits for the page. */
const DisputeNote = ({
  summary,
}: {
  summary: EventCardData["trustSummary"];
}) => {
  const contested = summary?.contested ?? 0;
  if (contested === 0) {
    return null;
  }
  return (
    <span className="text-trust-contested inline-flex items-center gap-1.5 text-xs">
      <TrustDot label="contested" />
      {plural(contested, "disputed claim")}
    </span>
  );
};

const titleSize = {
  lead: "text-2xl sm:text-[1.75rem] leading-tight",
  default: "text-lg leading-snug",
  compact: "text-base leading-snug",
} as const;

/** An event as it appears in lists: what, where and when, then how widely it is reported and whether it is disputed. */
const EventCard = ({
  event,
  className,
  headingLevel = "h3",
  size = "default",
  showSummary = false,
  children,
  extra,
}: {
  event: EventCardData;
  className?: string;
  headingLevel?: "h2" | "h3";
  size?: keyof typeof titleSize;
  showSummary?: boolean;
  /** Shown between the title and the evidence line, e.g. the latest developments. */
  children?: ReactNode;
  extra?: ReactNode;
}) => {
  const Heading = headingLevel;
  return (
    <article className={cn("group/event", className)}>
      <EventKicker event={event} />
      <Heading
        className={cn(
          "font-display mt-1 font-semibold text-pretty",
          titleSize[size]
        )}
      >
        <Link
          to="/events/$id"
          params={{ id: event.id }}
          className="decoration-1 underline-offset-[3px] group-hover/event:underline"
        >
          {event.title}
        </Link>
      </Heading>
      {showSummary ? (
        <p className="text-muted-foreground mt-1.5 line-clamp-3 text-sm leading-relaxed text-pretty">
          {event.summary}
        </p>
      ) : null}
      {children}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        <CoverageLine
          blocs={event.blocs}
          documentCount={event.documentCount}
          originGroupCount={event.originGroupCount}
          full={size === "lead"}
        />
        <DisputeNote summary={event.trustSummary} />
        {extra}
      </div>
    </article>
  );
};

export default EventCard;
