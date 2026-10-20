import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import type { BlockView, SentenceView } from "@world-ledger/reader/views";
import { ChevronDownIcon, PencilLineIcon } from "lucide-react";
import { useMemo, useState } from "react";
import type { ReactNode } from "react";

import { reader } from "@/reader/data";
import { EventEntry } from "@/reader/events";
import { formatAgo } from "@/reader/format";
import { coverageLine, disputedLine } from "@/reader/marks";
import { RefLink } from "@/reader/peek";
import { Prose, Statements } from "@/reader/prose";
import { BlockSheet } from "@/reader/sheet";
import { BackLink } from "@/reader/shell";
import { GlanceGrid } from "@/reader/tiles/tile";
import { useVisit } from "@/reader/trail";

/** A part of the reading: its name on the left, its content in a column on the right. */
const Part = ({
  id,
  label,
  note,
  children,
}: {
  id?: string;
  label: string;
  note?: string;
  children: ReactNode;
}) => (
  <section
    id={id}
    className="border-rd-hair grid scroll-mt-16 grid-cols-[minmax(0,1fr)_minmax(0,2.6fr)] gap-12 border-t py-14"
  >
    <div>
      <h2 className="rd-title-3 sticky top-20">{label}</h2>
      {note && (
        <p className="rd-footnote text-rd-ink-3 sticky top-28 mt-2">{note}</p>
      )}
    </div>
    <div className="max-w-[42.5rem] min-w-0">{children}</div>
  </section>
);

const FoldedProse = ({ sentences }: { sentences: SentenceView[] }) => {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Prose
        sentences={sentences}
        className={
          open ? "rd-body text-rd-ink" : "rd-body text-rd-ink line-clamp-3"
        }
      />
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rd-footnote text-rd-accent rd-focus mt-2 hover:underline"
        >
          Read the analysis
        </button>
      )}
    </div>
  );
};

const facts = (blocks: BlockView[]) =>
  blocks.flatMap((b) => (b.kind === "facts" ? [b] : []));
const analyses = (blocks: BlockView[]) =>
  blocks.flatMap((b) => (b.kind === "analysis" ? [b] : []));

const Story = () => {
  const { id } = Route.useParams();
  const story = useMemo(() => reader.story(id), [id]);
  const [open, setOpen] = useState<number | null>(null);
  if (!story) {
    throw notFound();
  }
  useVisit(`/next/stories/${id}`, story.title);
  const news = story.events.filter((e) => !e.background).toReversed();
  const earlier = story.events.filter((e) => e.background).toReversed();
  const disputed = disputedLine(story.strip);
  const openBlock = open === null ? undefined : story.blocks[open];
  const center = story.glance.find((t) => t.content.kind === "actors");

  return (
    <article className="mx-auto max-w-[70rem] px-6">
      <header className="max-w-[50rem] pt-8 pb-14">
        <BackLink className="mb-8 -ml-1" />
        <div className="rd-label flex flex-wrap items-center gap-x-3 gap-y-1">
          {story.topics.map((t) => (
            <span key={t.id} className="text-rd-accent">
              {t.name}
            </span>
          ))}
          {story.status === "developing" && (
            <span className="text-rd-ink-3">Developing</span>
          )}
        </div>
        <h1 className="rd-display mt-3 text-balance">{story.title}</h1>
        <Prose
          sentences={story.standfirst}
          className="rd-lede text-rd-ink-2 mt-6 text-pretty"
        />
        <p className="rd-footnote text-rd-ink-3 mt-7 flex flex-wrap gap-x-2">
          <span>Updated {formatAgo(story.updatedAt, reader.now)}</span>
          <span aria-hidden="true">·</span>
          <span>{coverageLine(story.strip)}</span>
          {disputed && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-st-disputed-text">{disputed}</span>
            </>
          )}
          {center?.content.kind === "actors" && center.content.nodes[0] && (
            <>
              <span aria-hidden="true">·</span>
              <Link
                to="/next/graph"
                search={{ center: center.content.nodes[0].id }}
                className="text-rd-accent rd-focus hover:underline"
              >
                Open in graph
              </Link>
            </>
          )}
        </p>
      </header>

      {story.glance.length > 0 && (
        <GlanceGrid
          tiles={story.glance}
          onOpen={(tile) => setOpen(tile.block)}
        />
      )}

      <div className="mt-20">
        {facts(story.blocks).map((block) => (
          <Part key={block.title} label={block.title}>
            <Statements sentences={block.sentences} />
          </Part>
        ))}

        <Part id="events" label="Event by event" note="Newest first">
          <div className="space-y-12">
            {news.map((event) => (
              <EventEntry key={event.id} event={event} />
            ))}
          </div>
          {earlier.length > 0 && (
            <details className="group mt-12">
              <summary className="rd-callout text-rd-accent rd-focus inline-flex cursor-pointer list-none items-center gap-1 rounded hover:underline [&::-webkit-details-marker]:hidden">
                {earlier.length} earlier{" "}
                {earlier.length === 1 ? "happening" : "happenings"}, from
                background in later reports
                <ChevronDownIcon
                  className="size-4 transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <div className="mt-8 space-y-12">
                {earlier.map((event) => (
                  <EventEntry key={event.id} event={event} />
                ))}
              </div>
            </details>
          )}
        </Part>

        {analyses(story.blocks).map((block, i) => (
          // oxlint-disable-next-line react/no-array-index-key -- a story has at most a few analyses, in fixed order
          <Part key={i} label="Analysis" note="Interpretation, not reporting">
            <FoldedProse sentences={block.sentences} />
          </Part>
        ))}

        <Part label="How this was checked">
          <p className="rd-body text-rd-ink-2">
            Before publishing, the editor reread each of the{" "}
            {story.checks.checked} sentences on this page against the claims it
            cites.
            {story.checks.revised.length > 0
              ? ` ${story.checks.revised.length === 1 ? "One was" : `${story.checks.revised.length} were`} changed:`
              : " None needed changing."}
          </p>
          {story.checks.revised.length > 0 && (
            <ul className="mt-6 space-y-4">
              {story.checks.revised.map((r) => (
                <li key={r.text} className="bg-rd-tile rounded-2xl p-5">
                  <div className="rd-label text-rd-ink flex items-center gap-1.5">
                    <PencilLineIcon className="size-3.5" aria-hidden="true" />
                    {r.reason}
                  </div>
                  <p className="rd-callout text-rd-ink-3 mt-3 line-through decoration-1">
                    {r.before}
                  </p>
                  <p className="rd-callout text-rd-ink mt-1.5">{r.text}</p>
                </li>
              ))}
            </ul>
          )}
        </Part>

        {story.related.length > 0 && (
          <Part label="Connected stories">
            <ul className="space-y-4">
              {story.related.map((r) => (
                <li key={r.id}>
                  <RefLink
                    target={{ type: "story", id: r.id }}
                    plain
                    className="rd-headline hover:underline"
                  >
                    {r.title}
                  </RefLink>
                  <div className="rd-footnote text-rd-ink-3 mt-0.5">
                    {r.via.replaceAll("_", " ")}
                  </div>
                </li>
              ))}
            </ul>
          </Part>
        )}
      </div>

      {openBlock && (
        <BlockSheet
          block={openBlock}
          context={story.title}
          onClose={() => setOpen(null)}
        />
      )}
    </article>
  );
};

export const Route = createFileRoute("/_auth/next/stories/$id")({
  component: Story,
  head: ({ params }) => ({
    meta: [
      { title: `${reader.story(params.id)?.title ?? "Story"} · World Ledger` },
    ],
  }),
});
