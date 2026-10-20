import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import { standingNames } from "@world-ledger/reader/standing";
import type { Standing } from "@world-ledger/reader/standing";
import type { RelationView, TrackRecord } from "@world-ledger/reader/views";
import { ArrowUpRightIcon } from "lucide-react";
import { useMemo } from "react";
import type { ReactNode } from "react";

import { Avatar } from "@/reader/avatar";
import { reader } from "@/reader/data";
import { formatAgo, formatWhen, relationName } from "@/reader/format";
import { StandingGlyph, standingFill } from "@/reader/marks";
import { RefLink } from "@/reader/peek";
import { Prose } from "@/reader/prose";
import { BackLink } from "@/reader/shell";
import { TileBody, TileFrame } from "@/reader/tiles/frame";
import { Network } from "@/reader/tiles/network";
import { useVisit } from "@/reader/trail";

const ORDER: Standing[] = [
  "established",
  "disputed",
  "uncorroborated",
  "doubtful",
];

/** How the entity's own claims have held up: one bar, the counts beside it. */
const RecordTile = ({
  record,
  name,
}: {
  record: TrackRecord;
  name: string;
}) => (
  <TileFrame label="Track record" className="col-span-2">
    <TileBody
      title="Track record"
      footer="Its own claims, by how independent reporting has since judged them"
    >
      <div className="flex items-baseline gap-2">
        <span className="rd-figure text-[2.75rem]">{record.total}</span>
        <span className="rd-callout text-rd-ink-2">claims made by {name}</span>
      </div>
      <div className="mt-auto flex h-2 gap-[2px] overflow-hidden rounded-full">
        {ORDER.filter((s) => record.counts[s] > 0).map((s) => (
          <span
            key={s}
            className="h-full"
            style={{
              flexGrow: record.counts[s],
              background: standingFill[s],
              opacity: s === "uncorroborated" ? 0.5 : 1,
            }}
          />
        ))}
      </div>
      <ul className="rd-footnote text-rd-ink-2 mt-3 flex flex-wrap gap-x-4 gap-y-1">
        {ORDER.filter((s) => record.counts[s] > 0).map((s) => (
          <li key={s} className="inline-flex items-center gap-1.5">
            <StandingGlyph standing={s} size={8} />
            <span className="rd-num text-rd-ink font-medium">
              {record.counts[s]}
            </span>{" "}
            {standingNames[s].toLowerCase()}
          </li>
        ))}
      </ul>
    </TileBody>
  </TileFrame>
);

const Part = ({ label, children }: { label: string; children: ReactNode }) => (
  <section className="border-rd-hair grid grid-cols-[minmax(0,1fr)_minmax(0,2.6fr)] gap-12 border-t py-14">
    <h2 className="rd-title-3">{label}</h2>
    <div className="max-w-[42.5rem] min-w-0">{children}</div>
  </section>
);

// A relation as a sentence, the other party linked: "Iran offers mediation to Saudi Arabia".
const RelationLine = ({
  relation,
  self,
}: {
  relation: RelationView;
  self: string;
}) => {
  const other =
    relation.subject.id === self ? relation.object : relation.subject;
  const name = (id: string, label: string) =>
    id === self ? (
      label
    ) : (
      <RefLink target={{ type: "entity", id }}>{label}</RefLink>
    );
  return (
    <li className="border-rd-hair flex items-center gap-3 border-b py-3 first:border-t">
      <Avatar name={other.name} image={other.image} size={32} />
      <div className="min-w-0 flex-1">
        <div className="rd-callout">
          {name(relation.subject.id, relation.subject.name)}{" "}
          <span className="text-rd-ink-2">{relationName(relation.type)}</span>{" "}
          {name(relation.object.id, relation.object.name)}
        </div>
        {relation.validFrom && (
          <div className="rd-footnote text-rd-ink-3">
            since {relation.validFrom}
          </div>
        )}
      </div>
      {relation.standing !== "established" && (
        <StandingGlyph standing={relation.standing} size={9} />
      )}
    </li>
  );
};

const Entity = () => {
  const { id } = Route.useParams();
  const entity = useMemo(() => reader.entity(id), [id]);
  if (!entity) {
    throw notFound();
  }
  useVisit(`/next/entities/${id}`, entity.name);
  const line = entity.wikidataDescription ?? entity.description;
  const hasNetwork = entity.network.edges.length > 0;

  return (
    <article className="mx-auto max-w-[70rem] px-6">
      <header className="pt-8 pb-14">
        <BackLink className="mb-8 -ml-1" />
        <div className="flex items-center gap-7">
          <Avatar name={entity.name} image={entity.image} size={104} />
          <div className="min-w-0">
            <h1 className="rd-display">{entity.name}</h1>
            {line && (
              <p className="rd-lede text-rd-ink-2 mt-2 first-letter:uppercase">
                {line}
              </p>
            )}
            <p className="rd-footnote text-rd-ink-3 mt-4 flex flex-wrap gap-x-2">
              <span className="capitalize">
                {entity.type.replaceAll("_", " ")}
              </span>
              {entity.qid && (
                <>
                  <span aria-hidden="true">·</span>
                  <a
                    href={`https://www.wikidata.org/wiki/${entity.qid}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-rd-accent rd-focus inline-flex items-center gap-0.5 hover:underline"
                  >
                    Wikidata
                    <ArrowUpRightIcon className="size-3" aria-hidden="true" />
                  </a>
                </>
              )}
              {hasNetwork && (
                <>
                  <span aria-hidden="true">·</span>
                  <Link
                    to="/next/graph"
                    search={{ center: entity.id }}
                    className="text-rd-accent rd-focus hover:underline"
                  >
                    Open in graph
                  </Link>
                </>
              )}
            </p>
          </div>
        </div>
      </header>

      <div className="grid auto-rows-[15rem] grid-cols-4 gap-4">
        {hasNetwork && (
          <TileFrame label="Relations" className="col-span-2 row-span-2">
            <div className="relative h-full">
              <Network
                nodes={entity.network.nodes}
                edges={entity.network.edges}
                center={entity.id}
                avatar={34}
                insets={{ top: 64, right: 72, bottom: 40, left: 72 }}
              />
              <div className="rd-label text-rd-ink-2 absolute top-4 left-5">
                Relations
              </div>
            </div>
          </TileFrame>
        )}
        <TileFrame
          label="In the news"
          className={hasNetwork ? "col-span-2" : "col-span-2 row-span-1"}
        >
          <TileBody title="In the news">
            <ul className="flex flex-1 flex-col justify-around">
              {entity.stories.slice(0, 3).map((s) => (
                <li key={s.id} className="min-w-0">
                  <RefLink
                    target={{ type: "story", id: s.id }}
                    plain
                    className="rd-callout line-clamp-1 font-semibold hover:underline"
                  >
                    {s.title}
                  </RefLink>
                  <div className="rd-footnote text-rd-ink-3">
                    {s.role.replaceAll("_", " ")} ·{" "}
                    {formatAgo(s.updatedAt, reader.now)}
                  </div>
                </li>
              ))}
            </ul>
          </TileBody>
        </TileFrame>
        {entity.trackRecord && (
          <RecordTile record={entity.trackRecord} name={entity.name} />
        )}
      </div>

      <div className="mt-20">
        {entity.profile.length > 0 && (
          <Part label="Profile">
            <Prose sentences={entity.profile} className="rd-body" />
          </Part>
        )}
        {entity.relations.length > 0 && (
          <Part label="Relations">
            <ul>
              {entity.relations.map((r) => (
                <RelationLine key={r.id} relation={r} self={entity.id} />
              ))}
            </ul>
          </Part>
        )}
        <Part label="Appearances">
          <ol className="space-y-6">
            {entity.timeline.slice(0, 12).map((entry) => (
              <li key={entry.eventId}>
                <div className="rd-footnote text-rd-ink-3">
                  {formatWhen(entry.when, reader.now)} · {entry.storyTitle}
                </div>
                <RefLink
                  target={{ type: "event", id: entry.eventId }}
                  plain
                  className="rd-headline mt-0.5 block hover:underline"
                >
                  {entry.headline}
                </RefLink>
              </li>
            ))}
          </ol>
        </Part>
      </div>
    </article>
  );
};

export const Route = createFileRoute("/_auth/next/entities/$id")({
  component: Entity,
  head: ({ params }) => ({
    meta: [
      { title: `${reader.entityName(params.id) ?? "Entity"} · World Ledger` },
    ],
  }),
});
