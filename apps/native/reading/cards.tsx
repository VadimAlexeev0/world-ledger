import {
  coverageLine,
  disputedLine,
  formatAgo,
} from "@world-ledger/views/format";
import type { Tile } from "@world-ledger/views/views/blocks";
import type { StoryGist, StoryCard } from "@world-ledger/views/views/story";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";

import { Txt } from "@/components/txt";
import { GUTTER, radius, useColors } from "@/lib/theme";

import { TileFace, captionOf } from "./blocks";
import { QuietButton, Rows } from "./detail";
import { storyHref, topicHref } from "./links";
import { STANDING_TEXT } from "./marks";
import { usePeek } from "./peek";
import { Prose } from "./prose";

// Stories on a front page (product.md §3.2, design.md §9: home cards go one per row on a phone),
// as the web draws them (apps/web/src/reading/home/cards.tsx).

const MORE_SHOWN = 6;

const leadText = (story: StoryGist): string =>
  story.lead ? story.lead.segments.map((s) => s.text).join("") : "";

/** When a story last moved, how widely it is reported, and the disputed count if any. */
export const StoryMeta = ({
  story,
  now,
}: {
  story: Pick<StoryGist, "updatedAt" | "strip">;
  now: number;
}) => {
  const disputed = disputedLine(story.strip);
  return (
    <Txt t="footnote" color="rd-ink-3">
      {`${formatAgo(story.updatedAt, now)} · ${coverageLine(story.strip)}`}
      {disputed && (
        <Txt t="footnote" color={STANDING_TEXT.disputed}>
          {` · ${disputed}`}
        </Txt>
      )}
    </Txt>
  );
};

export const TopicLabel = ({
  story,
  linked = false,
}: {
  story: Pick<StoryGist, "topics">;
  linked?: boolean;
}) => {
  const [topic] = story.topics;
  if (!topic) {
    return null;
  }
  return (
    <Txt
      t="label"
      color="rd-accent"
      accessibilityRole={linked ? "link" : undefined}
      onPress={linked ? () => router.push(topicHref(topic.id)) : undefined}
    >
      {topic.name}
    </Txt>
  );
};

/** A tile drawn as a story's picture: it shows, it does not open a sheet. */
export const StillTile = ({ tile, height }: { tile: Tile; height: number }) => {
  const colors = useColors();
  const { width } = useWindowDimensions();
  const inner = width - GUTTER * 2 - 32;
  return (
    <View
      style={{
        height,
        padding: 16,
        borderRadius: radius.tile,
        backgroundColor: colors["rd-tile"],
        overflow: "hidden",
        gap: 8,
      }}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <Txt t="label" color="rd-ink-3" numberOfLines={1}>
        {captionOf(tile.content)}
      </Txt>
      <TileFace content={tile.content} width={inner} />
    </View>
  );
};

/** The day's most significant story: its picture, headline, first line and latest development. */
export const LeadStory = ({ card, now }: { card: StoryCard; now: number }) => {
  const peek = usePeek();
  const colors = useColors();
  return (
    <View className="gap-3">
      {card.cover && (
        <Pressable
          onPress={() => router.push(storyHref(card.id))}
          accessible={false}
        >
          <StillTile tile={card.cover} height={210} />
        </Pressable>
      )}
      <TopicLabel story={card} linked />
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={card.title}
        onPress={() => router.push(storyHref(card.id))}
        className="active:opacity-60"
      >
        <Txt t="sheet-title">{card.title}</Txt>
      </Pressable>
      {card.lead && <Prose sentences={[card.lead]} t="body" />}
      {card.latest && (
        <View
          style={{
            borderTopWidth: 0.5,
            borderTopColor: colors["rd-hair-2"],
            paddingTop: 12,
            marginTop: 4,
            gap: 2,
          }}
        >
          <Txt t="label" color="rd-ink-3">
            Latest
          </Txt>
          <Txt
            t="callout"
            weight={500}
            accessibilityRole="link"
            onPress={() =>
              peek({ type: "event", id: card.latest?.eventId ?? "" })
            }
          >
            {card.latest.headline}
          </Txt>
        </View>
      )}
      <StoryMeta story={card} now={now} />
    </View>
  );
};

/** A story under the lead: small picture, headline and first lines; the whole card is one link. */
export const StoryCardView = ({
  card,
  now,
}: {
  card: StoryCard;
  now: number;
}) => (
  <Pressable
    accessibilityRole="link"
    accessibilityLabel={card.title}
    onPress={() => router.push(storyHref(card.id))}
    className="active:opacity-70"
  >
    <View className="gap-1.5">
      {card.smallCover && <StillTile tile={card.smallCover} height={150} />}
      <View className="gap-1 px-1 pt-2">
        <TopicLabel story={card} />
        <Txt t="headline">{card.title}</Txt>
        {card.lead && (
          <Txt t="callout" color="rd-ink-2" numberOfLines={2}>
            {leadText(card)}
          </Txt>
        )}
        <StoryMeta story={card} now={now} />
      </View>
    </View>
  </Pressable>
);

/** Further stories by headline, six at a time (design.md §5.2: a front page, not an index). */
export const MoreStories = ({
  cards,
  now,
}: {
  cards: readonly StoryCard[];
  now: number;
}) => {
  const [shown, setShown] = useState(MORE_SHOWN);
  const rest = cards.length - shown;
  return (
    <View>
      <Rows>
        {cards.slice(0, shown).map((card) => (
          <Pressable
            key={card.id}
            accessibilityRole="link"
            accessibilityLabel={card.title}
            onPress={() => router.push(storyHref(card.id))}
            className="gap-1 py-4 active:opacity-60"
          >
            <TopicLabel story={card} />
            <Txt t="headline">{card.title}</Txt>
            <StoryMeta story={card} now={now} />
          </Pressable>
        ))}
      </Rows>
      {rest > 0 && (
        <View className="pt-2">
          <QuietButton
            label={`${Math.min(rest, MORE_SHOWN)} more stories`}
            onPress={() => setShown((n) => n + MORE_SHOWN)}
          />
        </View>
      )}
    </View>
  );
};
