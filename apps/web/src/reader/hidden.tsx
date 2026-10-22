import { formatWhen, relationName } from "@world-ledger/reader/format";
import { cn } from "@world-ledger/ui/lib/utils";
import { useState } from "react";
import type { ReactNode } from "react";

import { WhySheet } from "@/console/why";

import { Avatar } from "./avatar";
import { useCorrect } from "./data/console";
import type { HiddenOnPage } from "./data/console";
import { useNow } from "./data/now";
import { Chip, joinParts } from "./detail";

// What the owner still sees of records readers no longer do (DESIGN.md §8): each stands in its
// place dimmed to half, with a chip saying hidden or deleted and an undo at full strength. Nothing
// here reaches a reader: the records come only to the owner.

type OutOfView = NonNullable<HiddenOnPage["self"]>;

const CHIP: Record<OutOfView, string> = {
  hidden: "Hidden",
  deleted: "Deleted",
};

/** The chip and the undo, at full strength beside a dimmed record. */
export const HiddenMark = ({
  kind,
  id,
  visibility,
  className,
}: {
  kind: "story" | "event" | "claim" | "entity" | "relation";
  id: string;
  visibility: OutOfView;
  className?: string;
}) => {
  const correct = useCorrect();
  const [asking, setAsking] = useState(false);
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <Chip>{CHIP[visibility]}</Chip>
      <button
        type="button"
        onClick={() => setAsking(true)}
        className="rd-footnote rd-focus text-rd-accent rounded hover:underline disabled:opacity-60"
      >
        Undo…
      </button>
      {asking && (
        <WhySheet
          title={`Undo: show this ${kind} again`}
          note="Readers see it again, as it was."
          action="Undo"
          mode="operational"
          pending={correct.isPending}
          error={correct.error?.message ?? null}
          onSubmit={(why) =>
            correct.mutate(
              { kind, id, action: "undo", why },
              { onSuccess: () => setAsking(false) }
            )
          }
          onCancel={() => setAsking(false)}
        />
      )}
    </span>
  );
};

/** A part of a page readers no longer see, dimmed to half. */
export const Dimmed = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => <div className={cn("opacity-50", className)}>{children}</div>;

/** An event hidden from its story, in its place among the others. */
export const HiddenEventEntry = ({
  event,
}: {
  event: HiddenOnPage["events"][number];
}) => {
  const now = useNow();
  return (
    <article id={event.id} className="scroll-mt-20">
      <HiddenMark kind="event" id={event.id} visibility={event.visibility} />
      <Dimmed className="mt-2">
        <div className="rd-footnote text-rd-ink-3">
          {joinParts([
            formatWhen(event.when, now),
            event.place,
            event.scheduled ? "Scheduled" : null,
          ])}
        </div>
        <h3 className="rd-title-3 mt-1">{event.headline}</h3>
      </Dimmed>
    </article>
  );
};

/** A claim hidden from an event readers still see. */
export const HiddenClaimLine = ({
  claim,
}: {
  claim: HiddenOnPage["claims"][number];
}) => (
  <li className="grid grid-cols-[0.875rem_1fr] gap-x-2">
    <span />
    <div className="min-w-0">
      <Dimmed>
        <p className="rd-callout text-rd-ink">{claim.proposition}</p>
      </Dimmed>
      <HiddenMark
        kind="claim"
        id={claim.id}
        visibility={claim.visibility}
        className="mt-1"
      />
    </div>
  </li>
);

/** A relation hidden from an entity's page, its other party's initials where the face would be. */
export const HiddenRelationRow = ({
  relation,
  self,
}: {
  relation: HiddenOnPage["relations"][number];
  self: string;
}) => (
  <li className="border-rd-hair flex items-center gap-3 border-b py-3 first:border-t">
    <Dimmed className="flex min-w-0 flex-1 items-center gap-3">
      <Avatar
        name={
          relation.subject.id === self
            ? relation.object.name
            : relation.subject.name
        }
        image={null}
        size={32}
      />
      <span className="rd-callout min-w-0">
        {relation.subject.name}{" "}
        <span className="text-rd-ink-2">{relationName(relation.type)}</span>{" "}
        {relation.object.name}
      </span>
    </Dimmed>
    <HiddenMark
      kind="relation"
      id={relation.id}
      visibility={relation.visibility}
    />
  </li>
);
