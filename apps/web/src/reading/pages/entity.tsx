import { Link } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";
import {
  relationOrigin,
  relationSpan,
  formatWhen,
  plural,
  typeName,
} from "@world-ledger/views/format";
import { relationGroups } from "@world-ledger/views/relation-groups";
import type { RelationRow } from "@world-ledger/views/relation-groups";
import type { EntityView } from "@world-ledger/views/views/entity";
import { ArrowUpRightIcon } from "lucide-react";

import { Avatar } from "../avatar";
import { useHiddenOnPage } from "../data/console";
import type { HiddenOnPage } from "../data/console";
import { useNow } from "../data/now";
import { useEntityView } from "../data/views";
import { Chip, joinParts } from "../detail";
import { Part } from "../fold";
import { HiddenMark, HiddenRelationRow } from "../hidden";
import { StandingGlyph } from "../marks";
import { OwnerMenu } from "../owner-menu";
import { RefLink } from "../peek/ref-link";
import { Prose } from "../prose";
import { BlockSheet } from "../sheets/sheet";
import { BackLink } from "../shell/shell";
import { SkeletonLines, ViewState } from "../states";
import { GlanceGrid, GlanceSkeleton } from "../tiles/tile";
import { useVisit } from "../trail";

const APPEARANCES = 12;

type Appearance = EntityView["timeline"][number];

/**
 * Appearances in runs by story, newest first: a story's title is said once over its run, not over
 * every event in it (design.md §1; 8 Dec: one title twelve times on Eisenkot's page).
 */
const storyRuns = (
  entries: readonly Appearance[]
): [Appearance, ...Appearance[]][] => {
  const runs: [Appearance, ...Appearance[]][] = [];
  for (const entry of entries) {
    const last = runs.at(-1);
    if (last && last[0].storyId === entry.storyId) {
      last.push(entry);
    } else {
      runs.push([entry]);
    }
  }
  return runs;
};

// One tie in its group, read from the page's side: the other party's face and name, which
// recentre, and below it when the tie held and what backs it, which opens the claims behind it.
const RelationRowItem = ({ row }: { row: RelationRow }) => {
  const { relation, other } = row;
  const backing =
    relationOrigin(relation) ??
    (relation.claimIds.length > 0
      ? plural(relation.claimIds.length, "claim", "claims")
      : null);
  const detail = joinParts([relationSpan(relation), backing]);
  return (
    <li className="border-rd-hair flex items-center gap-3 border-b py-3 first:border-t">
      <Avatar name={other.name} image={other.image} size={32} />
      <div className="min-w-0 flex-1">
        <div className="rd-callout">
          <RefLink target={{ type: "entity", id: other.id }}>
            {other.name}
          </RefLink>
        </div>
        {detail && (
          <div className="rd-footnote">
            <RefLink
              target={{
                type: "relation",
                id: relation.id,
                subjectId: relation.subject.id,
              }}
              // Faintly underlined like the names above it: a link is never told apart by colour
              // alone (axe, link-in-text-block).
              className="text-rd-ink-3"
            >
              {detail}
            </RefLink>
          </div>
        )}
      </div>
      {relation.proposed && <Chip>Flagged</Chip>}
      {relation.basis === "claims" && relation.standing !== "established" && (
        <StandingGlyph standing={relation.standing} size={9} />
      )}
    </li>
  );
};

/** The entity's relations by what ties them, its own name said once in each label (design.md §3). */
const RelationList = ({ entity }: { entity: EntityView }) => (
  <div className="space-y-8">
    {relationGroups(entity.relations, entity).map((group) => (
      <section key={group.key} aria-label={group.label}>
        <h3 className="rd-callout mb-2 font-semibold">{group.label}</h3>
        <ul>
          {group.rows.map((row) => (
            <RelationRowItem key={row.relation.id} row={row} />
          ))}
        </ul>
      </section>
    ))}
  </div>
);

const EntityHeader = ({
  entity,
  hidden,
}: {
  entity: EntityView;
  // The entity's own state when the owner opens it out of readers' view.
  hidden: HiddenOnPage["self"];
}) => {
  const { line } = entity;
  return (
    <header className="tablet:pt-8 tablet:pb-14 pt-6 pb-10">
      <BackLink className="tablet:mb-8 mb-6 -ml-1" />
      <div className="tablet:flex-row tablet:items-center tablet:gap-7 flex flex-col gap-5">
        <Avatar
          name={entity.name}
          image={entity.image}
          size={104}
          className={hidden ? "opacity-50" : undefined}
        />
        <div className="min-w-0">
          {hidden && (
            <HiddenMark
              kind="entity"
              id={entity.id}
              visibility={hidden}
              className="mb-2"
            />
          )}
          <div className="flex items-start gap-3">
            <h1
              className={cn(
                "rd-display min-w-0 flex-1 text-balance",
                hidden && "opacity-50"
              )}
            >
              {entity.name}
            </h1>
            {!hidden && (
              <OwnerMenu
                kind="entity"
                id={entity.id}
                what="entity"
                entityType={entity.type}
                {...(line ? { line } : {})}
                className="mt-3"
              />
            )}
          </div>
          {line && (
            <p className="rd-lede text-rd-ink-2 mt-2 first-letter:uppercase">
              {line}
            </p>
          )}
          <p className="rd-footnote text-rd-ink-3 mt-4 flex flex-wrap gap-x-2">
            <span className="capitalize">{typeName(entity.type)}</span>
            {entity.qid && (
              <>
                <span aria-hidden="true">·</span>
                <a
                  href={`https://www.wikidata.org/wiki/${entity.qid}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-rd-accent rd-focus inline-flex items-center gap-0.5 rounded hover:underline"
                >
                  Wikidata
                  <ArrowUpRightIcon className="size-3" aria-hidden="true" />
                  <span className="sr-only">, opens in a new tab</span>
                </a>
              </>
            )}
            {entity.relations.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <Link
                  to="/graph"
                  search={{ center: entity.id }}
                  className="text-rd-accent rd-focus rounded hover:underline"
                >
                  Open in graph
                </Link>
              </>
            )}
          </p>
        </div>
      </div>
    </header>
  );
};

const EntityBody = ({
  entity,
  open,
  onOpen,
}: {
  entity: EntityView;
  open: number | undefined;
  onOpen: (block?: number) => void;
}) => {
  useVisit(`/entities/${entity.id}`, entity.name);
  const now = useNow();
  const { data: hidden } = useHiddenOnPage("entity", entity.id);
  const hiddenRelations = hidden?.relations ?? [];
  const openBlock = open === undefined ? undefined : entity.blocks[open];
  return (
    <article>
      <EntityHeader entity={entity} hidden={hidden?.self ?? null} />
      {entity.glance.length > 0 && (
        <GlanceGrid
          tiles={entity.glance}
          onOpen={(tile) => onOpen(tile.block)}
        />
      )}
      <div className="tablet:mt-20 mt-14">
        {entity.profile.length > 0 && (
          <Part label="Profile">
            <Prose sentences={entity.profile} className="rd-body" />
          </Part>
        )}
        {entity.relations.length + hiddenRelations.length > 0 && (
          <Part label="Relations">
            <RelationList entity={entity} />
            {hiddenRelations.length > 0 && (
              <ul className="mt-8">
                {hiddenRelations.map((r) => (
                  <HiddenRelationRow key={r.id} relation={r} self={entity.id} />
                ))}
              </ul>
            )}
          </Part>
        )}
        <Part label="Appearances" note="Newest first">
          {entity.timeline.length > 0 ? (
            <ol className="space-y-8">
              {storyRuns(entity.timeline.slice(0, APPEARANCES)).map((run) => (
                <li key={run[0].eventId}>
                  <Link
                    to="/stories/$id"
                    params={{ id: run[0].storyId }}
                    className="rd-label text-rd-ink-2 rd-focus rounded hover:underline"
                  >
                    {run[0].storyTitle}
                  </Link>
                  <ol className="mt-2 space-y-2.5">
                    {run.map((entry) => (
                      <li
                        key={entry.eventId}
                        className="grid grid-cols-[4.5rem_1fr] gap-3"
                      >
                        <span className="rd-footnote text-rd-ink-3 rd-num pt-0.5">
                          {formatWhen(entry.when, now)}
                        </span>
                        <RefLink
                          target={{
                            type: "event",
                            id: entry.eventId,
                            storyId: entry.storyId,
                          }}
                          plain
                          className="rd-callout text-rd-ink font-medium hover:underline"
                        >
                          {entry.headline}
                        </RefLink>
                      </li>
                    ))}
                  </ol>
                </li>
              ))}
            </ol>
          ) : (
            <p className="rd-callout text-rd-ink-3">
              Not yet named in any reported event.
            </p>
          )}
        </Part>
      </div>
      {openBlock && (
        <BlockSheet
          block={openBlock}
          context={entity.name}
          onClose={() => onOpen()}
        />
      )}
    </article>
  );
};

const EntitySkeleton = () => (
  <div className="tablet:pb-14 pt-14 pb-10">
    <div className="flex items-center gap-7">
      <div className="bg-rd-inset size-[104px] shrink-0 rounded-full" />
      <div className="min-w-0 flex-1">
        <SkeletonLines lines={1} last="45%" className="rd-display" />
        <SkeletonLines lines={1} last="70%" className="rd-lede mt-3" />
      </div>
    </div>
    <GlanceSkeleton className="mt-14" />
  </div>
);

/** An entity (product.md §3.4): profile, relations, in the news, track record, timeline. */
export const EntityPage = ({
  id,
  open,
  onOpen,
}: {
  id: string;
  open: number | undefined;
  onOpen: (block?: number) => void;
}) => {
  const query = useEntityView(id);
  return (
    <div className="rd-page pb-24">
      <ViewState
        query={query}
        what="page"
        skeleton={<EntitySkeleton />}
        notFound={{
          title: "No such entry",
          sentence:
            "The ledger holds no person, place or organisation at this address.",
        }}
      >
        {(entity) => <EntityBody entity={entity} open={open} onOpen={onOpen} />}
      </ViewState>
    </div>
  );
};
