import { useQuery } from "@tanstack/react-query";
import {
  coverageLine,
  disputedLine,
  formatAgo,
  formatDay,
  plural,
  storyLinkPhrase,
} from "@world-ledger/views/format";
import type { BlockOf, BlockView } from "@world-ledger/views/views/blocks";
import type { StoryView } from "@world-ledger/views/views/story";
import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { View } from "react-native";
import type { ScrollView } from "react-native";

import { Txt } from "@/components/txt";
import { useColors } from "@/lib/theme";
import { Glance } from "@/reading/blocks";
import { PressRow, QuietButton } from "@/reading/detail";
import { EventEntry } from "@/reading/events";
import { storyHref, topicHref } from "@/reading/links";
import { STANDING_TEXT } from "@/reading/marks";
import { Part, Scroll, ViewState } from "@/reading/page";
import { Prose } from "@/reading/prose";
import { orpc } from "@/utils/orpc";

// A story (product.md §3.3), in the web's order (apps/web/src/reading/pages/story.tsx): header and
// standfirst, the glance grid, statements, event by event, analysis, how it was checked, and the
// stories it connects to.

const factsOf = (blocks: BlockView[]) =>
  blocks.filter((b): b is BlockOf<"facts"> => b.kind === "facts");
const analysesOf = (blocks: BlockView[]) =>
  blocks.filter((b): b is BlockOf<"analysis"> => b.kind === "analysis");

const Header = ({ story }: { story: StoryView }) => {
  const disputed = disputedLine(story.strip);
  return (
    <View className="gap-3 pb-8">
      <View className="flex-row flex-wrap gap-x-3 gap-y-1">
        {story.topics.map((t) => (
          <Txt
            key={t.id}
            t="label"
            color="rd-accent"
            accessibilityRole="link"
            onPress={() => router.push(topicHref(t.id))}
          >
            {t.name}
          </Txt>
        ))}
        {story.status === "developing" && (
          <Txt t="label" color="rd-ink-3">
            Developing
          </Txt>
        )}
      </View>
      <Txt t="display" accessibilityRole="header">
        {story.title}
      </Txt>
      {story.edited ? (
        <Prose sentences={story.standfirst} t="lede" color="rd-ink-2" />
      ) : (
        // Before its first edition a story has a working title and its records, and says so.
        <Txt t="callout" color="rd-ink-3">
          Not written up yet. Its events and claims follow as the ledger records
          them.
        </Txt>
      )}
      <Txt t="footnote" color="rd-ink-3">
        {`Updated ${formatAgo(story.updatedAt, story.now)} · ${coverageLine(story.strip)}`}
        {disputed && (
          <Txt t="footnote" color={STANDING_TEXT.disputed}>
            {` · ${disputed}`}
          </Txt>
        )}
      </Txt>
      {story.graphCenter && (
        <QuietButton
          label="Open in graph"
          kind="link"
          onPress={() =>
            router.push({
              pathname: "/graph",
              params: { center: story.graphCenter ?? "" },
            })
          }
        />
      )}
    </View>
  );
};

const Change = ({
  change,
  when,
}: {
  change: { text: string; before: string; reason: string };
  when?: string;
}) => (
  <View className="gap-1.5 py-3">
    <Txt t="footnote" color="rd-ink-3">
      {when ? `${when} · ${change.reason}` : change.reason}
    </Txt>
    <Txt
      t="callout"
      color="rd-ink-3"
      style={{ textDecorationLine: "line-through" }}
    >
      {change.before}
    </Txt>
    <Txt t="callout">{change.text}</Txt>
  </View>
);

const Checks = ({ checks }: { checks: StoryView["checks"] }) => (
  <Part title="How this was checked">
    {checks.corrected.length > 0 && (
      <View>
        <Txt t="body" color="rd-ink-2">
          Corrected since publishing:
        </Txt>
        {checks.corrected.map((c) => (
          <Change key={`${c.at}-${c.text}`} change={c} when={formatDay(c.at)} />
        ))}
      </View>
    )}
    <Txt t="body" color="rd-ink-2">
      {`Before publishing, the editor reread each of the ${checks.checked} sentences on this page against the claims it cites.`}
      {checks.revised.length > 0
        ? ` ${checks.revised.length === 1 ? "One was" : `${checks.revised.length} were`} changed:`
        : " None needed changing."}
    </Txt>
    {checks.revised.map((r) => (
      <Change key={r.text} change={r} />
    ))}
    <QuietButton
      label="How verification works"
      kind="link"
      onPress={() => router.push("/method")}
    />
  </Part>
);

const Folded = ({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) => {
  const [open, setOpen] = useState(false);
  return open ? (
    children
  ) : (
    <QuietButton label={label} onPress={() => setOpen(true)} />
  );
};

const Body = ({
  story,
  scrollTo,
  refetch,
}: {
  story: StoryView;
  scrollTo?: string;
  refetch: () => Promise<unknown>;
}) => {
  const colors = useColors();
  const scroll = useRef<ScrollView>(null);
  const eventsTop = useRef(0);
  const landed = useRef(false);
  const news = story.events.filter((e) => !e.background).toReversed();
  const earlier = story.events.filter((e) => e.background).toReversed();
  // A link to an event lands on its section once the page has laid it out.
  const onEventLayout = (id: string) => (y: number) => {
    if (id === scrollTo && !landed.current) {
      landed.current = true;
      scroll.current?.scrollTo({ y: eventsTop.current + y, animated: false });
    }
  };
  return (
    <Scroll refetch={refetch} ref={scroll}>
      <Header story={story} />
      <Glance tiles={story.glance} blocks={story.blocks} />
      {factsOf(story.blocks).map((block) => (
        <Part key={block.title} title={block.title}>
          <Prose sentences={block.sentences} />
        </Part>
      ))}
      <View
        onLayout={(e) => {
          eventsTop.current = e.nativeEvent.layout.y;
        }}
      >
        <Part title="Event by event">
          <Txt t="footnote" color="rd-ink-3" style={{ marginTop: -6 }}>
            Newest first
          </Txt>
          <View style={{ gap: 36, paddingTop: 8 }}>
            {news.map((e) => (
              <EventEntry
                key={e.id}
                event={e}
                now={story.now}
                onLayout={scrollTo ? onEventLayout(e.id) : undefined}
              />
            ))}
          </View>
          {earlier.length > 0 && (
            <View
              style={{
                marginTop: 28,
                paddingTop: 16,
                borderTopWidth: 0.5,
                borderTopColor: colors["rd-hair-2"],
              }}
            >
              <Folded
                label={`${plural(earlier.length, "earlier happening", "earlier happenings")}, from background in later reports`}
              >
                <View style={{ gap: 36 }}>
                  {earlier.map((e) => (
                    <EventEntry key={e.id} event={e} now={story.now} />
                  ))}
                </View>
              </Folded>
            </View>
          )}
        </Part>
      </View>
      {analysesOf(story.blocks).map((block) => (
        <Part
          key={block.sentences[0]?.claimIds.join(",") ?? "analysis"}
          title="Analysis"
        >
          <Txt t="footnote" color="rd-ink-3" style={{ marginTop: -6 }}>
            Interpretation, not reporting
          </Txt>
          <Folded label="Read the analysis">
            <Prose sentences={block.sentences} />
          </Folded>
        </Part>
      ))}
      {story.checks.checked > 0 && <Checks checks={story.checks} />}
      {story.related.length > 0 && (
        <Part title="Connected stories">
          {story.related.map((r) => (
            <PressRow
              key={`${r.id}${r.via}`}
              label={r.title}
              onPress={() => router.push(storyHref(r.id))}
            >
              <View className="gap-0.5 py-1">
                <Txt t="footnote" color="rd-ink-3">
                  {storyLinkPhrase(r.via, r.outgoing)}
                </Txt>
                <Txt t="headline">{r.title}</Txt>
              </View>
            </PressRow>
          ))}
        </Part>
      )}
    </Scroll>
  );
};

const StoryScreen = () => {
  const { id, event } = useLocalSearchParams<{ id: string; event?: string }>();
  const query = useQuery(orpc.reader.story.queryOptions({ input: { id } }));
  return (
    <ViewState query={query} what="story">
      {(story) => (
        <Body story={story} scrollTo={event} refetch={query.refetch} />
      )}
    </ViewState>
  );
};

export default StoryScreen;
