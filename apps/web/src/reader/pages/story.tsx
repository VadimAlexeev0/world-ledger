import { Link } from "@tanstack/react-router";
import {
  coverageLine,
  disputedLine,
  formatDay,
  plural,
  storyLinkPhrase,
} from "@world-ledger/reader/format";
import type { BlockOf, BlockView } from "@world-ledger/reader/views/blocks";
import type { StoryView } from "@world-ledger/reader/views/story";
import { PencilLineIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { orpc } from "@/utils/orpc";

import { Ago } from "../ago";
import { useHiddenOnPage } from "../data/console";
import type { HiddenOnPage } from "../data/console";
import { useStoryView } from "../data/views";
import { EventEntry } from "../events";
import { Fold, Part } from "../fold";
import { Dimmed, HiddenEventEntry, HiddenMark } from "../hidden";
import { PageUpdates } from "../new-updates";
import { OwnerMenu } from "../owner-menu";
import { OwnerStoryProvider, sentencesOf } from "../owner/story-context";
import type { OwnerStory } from "../owner/story-context";
import { RefLink } from "../peek/ref-link";
import { Prose, Statements } from "../prose";
import { BlockSheet } from "../sheets/sheet";
import { BackLink } from "../shell/shell";
import { SkeletonLines, ViewState } from "../states";
import { GlanceGrid, GlanceSkeleton } from "../tiles/tile";
import { useVisit } from "../trail";

const factsOf = (blocks: BlockView[]) =>
  blocks.filter((b): b is BlockOf<"facts"> => b.kind === "facts");
const analysesOf = (blocks: BlockView[]) =>
  blocks.filter((b): b is BlockOf<"analysis"> => b.kind === "analysis");

const FoldedProse = ({ block }: { block: BlockOf<"analysis"> }) => {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Prose
        sentences={block.sentences}
        className={
          open ? "rd-body text-rd-ink" : "rd-body text-rd-ink line-clamp-3"
        }
      />
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rd-footnote text-rd-accent rd-focus mt-2 rounded hover:underline"
        >
          Read the analysis
        </button>
      )}
    </div>
  );
};

/** A part that stands as it is: the counterpart of Dimmed. */
const Plain = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => <div className={className}>{children}</div>;

const StoryHeader = ({
  story,
  hidden,
}: {
  story: StoryView;
  // The story's own state when the owner opens it out of readers' view.
  hidden: HiddenOnPage["self"];
}) => {
  const disputed = disputedLine(story.strip);
  const Body = hidden ? Dimmed : Plain;
  return (
    <header className="tablet:pt-8 tablet:pb-14 max-w-[50rem] pt-6 pb-10">
      <BackLink className="tablet:mb-8 mb-6 -ml-1" />
      <div className="rd-label flex flex-wrap items-center gap-x-3 gap-y-1">
        {story.topics.map((t) => (
          <Link
            key={t.id}
            to="/topics/$id"
            params={{ id: t.id }}
            className="text-rd-accent rd-focus rounded hover:underline"
          >
            {t.name}
          </Link>
        ))}
        {story.status === "developing" && (
          <span className="text-rd-ink-3">Developing</span>
        )}
        {hidden && (
          <HiddenMark kind="story" id={story.id} visibility={hidden} />
        )}
      </div>
      <div className="mt-3 flex items-start gap-3">
        <Body className="min-w-0 flex-1">
          <h1 className="rd-display text-balance">{story.title}</h1>
        </Body>
        {!hidden && (
          <OwnerMenu kind="story" id={story.id} what="story" className="mt-3" />
        )}
      </div>
      <Body>
        {story.edited ? (
          <Prose
            sentences={story.standfirst}
            className="rd-lede text-rd-ink-2 mt-6 text-pretty"
          />
        ) : (
          // Before its first edition a story has a working title and its records, and says so.
          <p className="rd-callout text-rd-ink-3 mt-6 text-pretty">
            Not written up yet. Its events and claims follow as the ledger
            records them.
          </p>
        )}
      </Body>
      <p className="rd-footnote text-rd-ink-3 mt-7 flex flex-wrap gap-x-2">
        <span>
          Updated <Ago at={story.updatedAt} />
        </span>
        <span aria-hidden="true">·</span>
        <span>{coverageLine(story.strip)}</span>
        {disputed && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-st-disputed-text">{disputed}</span>
          </>
        )}
        {story.graphCenter && (
          <>
            <span aria-hidden="true">·</span>
            <Link
              to="/graph"
              search={{ center: story.graphCenter }}
              className="text-rd-accent rd-focus rounded hover:underline"
            >
              Open in graph
            </Link>
          </>
        )}
      </p>
    </header>
  );
};

interface Change {
  text: string;
  before: string;
  reason: string;
}

/** A sentence as it was and as it reads now, with why it changed. */
const ChangeRow = ({ change, when }: { change: Change; when?: string }) => (
  <li className="bg-rd-tile rounded-2xl p-5">
    <div className="rd-label text-rd-ink flex items-center gap-1.5">
      <PencilLineIcon className="size-3.5" aria-hidden="true" />
      {when ? `${when} · ${change.reason}` : change.reason}
    </div>
    <p className="rd-callout text-rd-ink-3 mt-3 line-through decoration-1">
      {change.before}
    </p>
    <p className="rd-callout text-rd-ink mt-1.5">{change.text}</p>
  </li>
);

const Checks = ({ checks }: { checks: StoryView["checks"] }) => (
  <Part label="How this was checked">
    {checks.corrected.length > 0 && (
      <div className="mb-8">
        <p className="rd-body text-rd-ink-2">Corrected since publishing:</p>
        <ul className="mt-6 space-y-4">
          {checks.corrected.map((c) => (
            <ChangeRow
              key={`${c.at}-${c.text}`}
              change={c}
              when={formatDay(c.at)}
            />
          ))}
        </ul>
      </div>
    )}
    <p className="rd-body text-rd-ink-2">
      Before publishing, the editor reread each of the {checks.checked}{" "}
      sentences on this page against the claims it cites.
      {checks.revised.length > 0
        ? ` ${checks.revised.length === 1 ? "One was" : `${checks.revised.length} were`} changed:`
        : " None needed changing."}
    </p>
    {checks.revised.length > 0 && (
      <ul className="mt-6 space-y-4">
        {checks.revised.map((r) => (
          <ChangeRow key={r.text} change={r} />
        ))}
      </ul>
    )}
    <Link
      to="/method"
      className="rd-footnote rd-focus text-rd-accent mt-6 inline-block rounded hover:underline"
    >
      How verification works
    </Link>
  </Part>
);

type Entry =
  | { hidden: false; event: StoryView["events"][number] }
  | { hidden: true; event: HiddenOnPage["events"][number] };

/** Events newest first, with the owner's hidden ones in their places by date. */
const inPlace = (
  shown: StoryView["events"],
  hidden: HiddenOnPage["events"]
): Entry[] => {
  const out: Entry[] = shown.map((event) => ({ hidden: false, event }));
  for (const event of hidden) {
    const at = out.findIndex((e) => e.event.when.at < event.when.at);
    out.splice(at === -1 ? out.length : at, 0, { hidden: true, event });
  }
  return out;
};

const Entries = ({
  entries,
  claims,
}: {
  entries: Entry[];
  claims: HiddenOnPage["claims"];
}) =>
  entries.map((e) =>
    e.hidden ? (
      <HiddenEventEntry key={e.event.id} event={e.event} />
    ) : (
      <EventEntry
        key={e.event.id}
        event={e.event}
        hiddenClaims={claims.filter((c) => c.eventId === e.event.id)}
      />
    )
  );

const StoryBody = ({
  story,
  open,
  onOpen,
}: {
  story: StoryView;
  open: number | undefined;
  onOpen: (block?: number) => void;
}) => {
  useVisit(`/stories/${story.id}`, story.title);
  // A link to an event lands on its section once the story has drawn.
  useEffect(() => {
    const anchor = decodeURIComponent(window.location.hash.slice(1));
    if (anchor) {
      document
        .querySelector(`#${CSS.escape(anchor)}`)
        ?.scrollIntoView({ block: "start" });
    }
  }, []);
  const { data: hidden } = useHiddenOnPage("story", story.id);
  const hiddenEvents = hidden?.events ?? [];
  const hiddenClaims = hidden?.claims ?? [];
  const news = inPlace(
    story.events.filter((e) => !e.background).toReversed(),
    hiddenEvents.filter((e) => !e.background)
  );
  const earlier = inPlace(
    story.events.filter((e) => e.background).toReversed(),
    hiddenEvents.filter((e) => e.background)
  );
  const openBlock = open === undefined ? undefined : story.blocks[open];
  // What the owner's corrections choose among: this story's events, claims and sentences.
  const owned = useMemo<OwnerStory>(
    () => ({
      storyId: story.id,
      events: story.events.map((e) => ({
        id: e.id,
        headline: e.headline,
        claims: e.claims.map((c) => ({ id: c.id, proposition: c.proposition })),
      })),
      sentences: sentencesOf(story.standfirst, story.blocks),
    }),
    [story]
  );
  return (
    <OwnerStoryProvider value={owned}>
      <article>
        <PageUpdates
          scope={{ storyId: story.id }}
          since={story.now}
          queryKey={orpc.reader.story.key({ input: { id: story.id } })}
        />
        <StoryHeader story={story} hidden={hidden?.self ?? null} />
        {story.glance.length > 0 && (
          <GlanceGrid
            tiles={story.glance}
            onOpen={(tile) => onOpen(tile.block)}
          />
        )}
        <div className="tablet:mt-20 mt-14">
          {factsOf(story.blocks).map((block) => (
            <Part key={block.title} label={block.title}>
              <Statements sentences={block.sentences} />
            </Part>
          ))}
          <Part id="events" label="Event by event" note="Newest first">
            <div className="space-y-12">
              <Entries entries={news} claims={hiddenClaims} />
            </div>
            {earlier.length > 0 && (
              <Fold
                large
                className="mt-12"
                label={`${plural(earlier.length, "earlier happening", "earlier happenings")}, from background in later reports`}
              >
                <div className="mt-8 space-y-12">
                  <Entries entries={earlier} claims={hiddenClaims} />
                </div>
              </Fold>
            )}
          </Part>
          {analysesOf(story.blocks).map((block) => (
            <Part
              key={block.sentences[0]?.claimIds.join(",") ?? "analysis"}
              label="Analysis"
              note="Interpretation, not reporting"
            >
              <FoldedProse block={block} />
            </Part>
          ))}
          {story.checks.checked > 0 && <Checks checks={story.checks} />}
          {story.related.length > 0 && (
            <Part label="Connected stories">
              <ul className="space-y-4">
                {story.related.map((r) => (
                  <li key={`${r.id}${r.via}`}>
                    <div className="rd-footnote text-rd-ink-3">
                      {storyLinkPhrase(r.via, r.outgoing)}
                    </div>
                    <RefLink
                      target={{ type: "story", id: r.id }}
                      plain
                      className="rd-headline mt-0.5 block hover:underline"
                    >
                      {r.title}
                    </RefLink>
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
            onClose={() => onOpen()}
          />
        )}
      </article>
    </OwnerStoryProvider>
  );
};

const StorySkeleton = () => (
  <div className="tablet:pb-14 max-w-[50rem] pt-14 pb-10">
    <SkeletonLines lines={1} last="25%" className="rd-label" />
    <SkeletonLines lines={2} className="rd-display mt-3" />
    <SkeletonLines lines={3} className="rd-lede mt-6" />
    <GlanceSkeleton className="mt-14" />
  </div>
);

/** A story (AGENT-LOOP-PLAN.md §3.3): header, glance, statements, event by event, checks. */
export const StoryPage = ({
  id,
  open,
  onOpen,
}: {
  id: string;
  // The block whose sheet is open, kept in the address so it survives a reload and can be shared.
  open: number | undefined;
  onOpen: (block?: number) => void;
}) => {
  const query = useStoryView(id);
  return (
    <div className="rd-page pb-24">
      <ViewState
        query={query}
        what="story"
        skeleton={<StorySkeleton />}
        notFound={{
          title: "No such story",
          sentence:
            "The ledger holds no story at this address. It may have been merged into another.",
        }}
      >
        {(story) => (
          // Each story draws afresh, so its anchor is found again.
          <StoryBody key={story.id} story={story} open={open} onOpen={onOpen} />
        )}
      </ViewState>
    </div>
  );
};
