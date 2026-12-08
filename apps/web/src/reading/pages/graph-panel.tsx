import { cn } from "@world-ledger/ui/lib/utils";
import {
  relationOrigin,
  relationSpan,
  plural,
  relationName,
} from "@world-ledger/views/format";
import type { RelationView } from "@world-ledger/views/views/base";
import type { GraphView } from "@world-ledger/views/views/entity";
import { XIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Avatar } from "../avatar";
import { usePeekView } from "../data/views";
import { Chip, ClaimMeta, Eyebrow, joinParts, StandingMark } from "../detail";
import { StandingGlyph } from "../marks";
import { RefLink } from "../peek/ref-link";

const FOCUS_CLAIMS = 3;

/** The centre's face and line, a way to its page. */
export const CenterCard = ({ center }: { center: GraphView["center"] }) => (
  <div className="flex items-center gap-4">
    <Avatar name={center.name} image={center.image} size={56} />
    <div className="min-w-0">
      <RefLink
        target={{ type: "entity", id: center.id }}
        plain
        className="rd-title-3 hover:underline"
      >
        {center.name}
      </RefLink>
      {center.line && (
        <p className="rd-footnote text-rd-ink-2 line-clamp-2 first-letter:uppercase">
          {center.line}
        </p>
      )}
    </div>
  </div>
);

/** A relation brought forward without leaving the page: its parties, dates and claims. */
export const FocusedRelation = ({
  relation,
  onClear,
}: {
  relation: RelationView;
  onClear: () => void;
}) => {
  const peek = usePeekView({ type: "relation", id: relation.id });
  const backing = peek.data?.type === "relation" ? peek.data.backing : [];
  return (
    <section
      aria-label="Focused relation"
      className="bg-rd-bg rounded-rd-panel mt-5 p-4 shadow-[0_0_0_0.5px_var(--rd-hair-2)]"
    >
      <div className="flex items-start justify-between gap-3">
        <Eyebrow>{joinParts(["Relation", relationSpan(relation)])}</Eyebrow>
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear the focused relation"
          className="rd-focus text-rd-ink-3 hover:text-rd-ink -mt-1 -mr-1 rounded-full p-1"
        >
          <XIcon className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      <p className="rd-headline mt-1">
        {relation.subject.name}{" "}
        <span className="text-rd-ink-2 font-normal">
          {relationName(relation.type)}
        </span>{" "}
        {relation.object.name}
      </p>
      <p className="rd-footnote mt-1 flex flex-wrap items-center gap-2">
        {relationOrigin(relation) ? (
          <span className="text-rd-ink-2">
            {relationOrigin(relation)}, which no claim states
          </span>
        ) : (
          <StandingMark standing={relation.standing} spelled />
        )}
        {relation.proposed && <Chip>Flagged</Chip>}
      </p>
      <ul className="divide-rd-hair mt-3 divide-y">
        {backing.slice(0, FOCUS_CLAIMS).map((c) => (
          <li key={c.id} className="py-2.5">
            <RefLink
              target={{
                type: "claim",
                id: c.id,
                storyId: c.storyId,
                eventId: c.eventId,
              }}
              plain
              className="rd-callout text-rd-ink line-clamp-3 hover:underline"
            >
              {c.proposition}
            </RefLink>
            <ClaimMeta claim={c} className="mt-1" />
          </li>
        ))}
      </ul>
    </section>
  );
};

/** The centre's relations as sentences: a party recentres, the relation comes into focus. */
export const RelationList = ({
  relations,
  center,
  focused,
  onRecentre,
  onFocus,
}: {
  relations: RelationView[];
  center: string;
  focused: string | null;
  onRecentre: (id: string) => void;
  onFocus: (id: string) => void;
}) => {
  const name = (id: string, label: string): ReactNode =>
    id === center ? (
      <span className="text-rd-ink-2">{label}</span>
    ) : (
      <button
        type="button"
        onClick={() => onRecentre(id)}
        className="text-rd-ink rd-focus rounded font-medium hover:underline"
      >
        {label}
      </button>
    );
  return (
    <>
      <div className="rd-label text-rd-ink-3 mb-2">
        {plural(relations.length, "relation", "relations")}
      </div>
      <ul className="space-y-2.5">
        {relations.map((r) => (
          <li
            key={r.id}
            className={cn(
              "rd-footnote grid grid-cols-[0.75rem_1fr] items-baseline gap-x-2",
              focused === r.id && "text-rd-accent"
            )}
          >
            {r.basis === "claims" ? (
              <StandingGlyph standing={r.standing} size={8} />
            ) : (
              <span aria-hidden="true" />
            )}
            <span className={cn(r.past && focused !== r.id && "text-rd-ink-3")}>
              {name(r.subject.id, r.subject.name)}{" "}
              <button
                type="button"
                aria-pressed={focused === r.id}
                onClick={() => onFocus(r.id)}
                className={cn(
                  "rd-focus rounded hover:underline",
                  focused === r.id ? "text-rd-accent" : "text-rd-ink-3"
                )}
              >
                {relationName(r.type)}
              </button>{" "}
              {name(r.object.id, r.object.name)}
              {(relationSpan(r) ?? relationOrigin(r)) && (
                <span className="text-rd-ink-3">
                  {" "}
                  · {joinParts([relationSpan(r), relationOrigin(r)])}
                </span>
              )}
              {r.proposed && (
                <>
                  {" "}
                  <Chip>Flagged</Chip>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
};
