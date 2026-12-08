import { useInfiniteQuery } from "@tanstack/react-query";
import { formatAgo, formatPartialDate } from "@world-ledger/views/format";
import type {
  FeedCursor,
  FeedGroup,
  FeedItem,
  UpcomingItem,
} from "@world-ledger/views/views/story";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { Txt } from "@/components/txt";
import { useColors } from "@/lib/theme";
import { orpc } from "@/utils/orpc";

import { PressRow, QuietButton, Rows, joinParts } from "./detail";
import { storyHref } from "./links";
import { STANDING_TEXT } from "./marks";
import { EmptyLine } from "./page";
import { usePeek } from "./peek";

// The live feed in moments, and what is coming up (product.md §3.2), as the web tells them
// (apps/web/src/reading/home/feed.tsx).

const CHANGE_LABELS: Partial<Record<FeedItem["change"], string>> = {
  contested: "Contested",
  correction: "Correction",
};
const SHOWN_PER_MOMENT = 2;
const FEED_PAGE = 12;

interface FeedScope {
  storyId?: string;
  topicId?: string;
  entityId?: string;
}

const FeedLine = ({ item }: { item: FeedItem }) => {
  const peek = usePeek();
  const label = CHANGE_LABELS[item.change];
  return (
    <Txt
      t="callout"
      onPress={
        item.eventId
          ? () => peek({ type: "event", id: item.eventId ?? "" })
          : undefined
      }
      accessibilityRole={item.eventId ? "link" : undefined}
    >
      {label && (
        <Txt
          t="callout"
          weight={500}
          color={
            item.change === "contested" ? STANDING_TEXT.disputed : "rd-ink"
          }
        >
          {`${label} · `}
        </Txt>
      )}
      {item.headline}
    </Txt>
  );
};

const Moment = ({ group, now }: { group: FeedGroup; now: number }) => {
  const [open, setOpen] = useState(false);
  const shown = open ? group.items : group.items.slice(0, SHOWN_PER_MOMENT);
  const rest = group.items.length - SHOWN_PER_MOMENT;
  return (
    <View className="flex-row gap-3 py-4">
      <Txt t="footnote" color="rd-ink-3" style={{ width: 56, paddingTop: 1 }}>
        {formatAgo(group.at, now)}
      </Txt>
      <View style={{ flex: 1, gap: 6 }}>
        <PressRow
          label={group.storyTitle}
          onPress={() => router.push(storyHref(group.storyId))}
        >
          <Txt t="label" color="rd-ink-2">
            {group.storyTitle}
          </Txt>
        </PressRow>
        {shown.map((item) => (
          <FeedLine key={item.id} item={item} />
        ))}
        {rest > 0 && !open && (
          <QuietButton label={`${rest} more`} onPress={() => setOpen(true)} />
        )}
        {group.corroborated > 0 && (
          <Txt t="footnote" color="rd-ink-3">
            {`${group.corroborated} ${group.corroborated === 1 ? "claim" : "claims"} newly corroborated`}
          </Txt>
        )}
      </View>
    </View>
  );
};

/** Moments a dozen at a time; past what came with the page, older pages from the server. */
export const Feed = ({
  groups,
  next,
  scope,
  now,
}: {
  groups: readonly FeedGroup[];
  next: FeedCursor;
  scope: FeedScope;
  now: number;
}) => {
  const colors = useColors();
  const [count, setCount] = useState(FEED_PAGE);
  const [asked, setAsked] = useState(false);
  const earlier = useInfiniteQuery({
    ...orpc.reader.feed.infiniteOptions({
      input: (before: FeedCursor) => ({ ...scope, before }),
      initialPageParam: next,
      getNextPageParam: (page) => page.next ?? undefined,
    }),
    enabled: asked,
  });
  const seen = new Set(groups.map((g) => g.id));
  const all = [
    ...groups,
    ...(earlier.data?.pages ?? []).flatMap((p) =>
      p.groups.filter((g) => !seen.has(g.id))
    ),
  ];
  const more = !asked || earlier.hasNextPage || count < all.length;
  const showEarlier = () => {
    setCount((n) => n + FEED_PAGE);
    if (count + FEED_PAGE > all.length) {
      if (asked) {
        earlier.fetchNextPage();
      } else {
        setAsked(true);
      }
    }
  };
  if (all.length === 0) {
    return <EmptyLine>No updates in the last three days.</EmptyLine>;
  }
  return (
    <View>
      <View
        style={{ borderBottomWidth: 0.5, borderBottomColor: colors["rd-hair"] }}
      >
        <Rows>
          {all.slice(0, count).map((g) => (
            <Moment key={g.id} group={g} now={now} />
          ))}
        </Rows>
      </View>
      {more && (
        <View className="pt-3">
          <QuietButton
            label={earlier.isFetching ? "Loading…" : "Show earlier"}
            onPress={showEarlier}
          />
        </View>
      )}
    </View>
  );
};

/** Scheduled events from the stories' "what's next". */
export const ComingUp = ({ items }: { items: readonly UpcomingItem[] }) => {
  if (items.length === 0) {
    return <EmptyLine>No scheduled events yet.</EmptyLine>;
  }
  return (
    <Rows>
      {items.map((n) => (
        <PressRow
          key={`${n.storyId}${n.at}${n.label}`}
          label={n.label}
          onPress={() => router.push(storyHref(n.storyId))}
        >
          <View className="gap-0.5 py-3">
            <Txt t="label" color="rd-ink-3">
              {joinParts([formatPartialDate(n.at), n.storyTitle])}
            </Txt>
            <Txt t="callout">{n.label}</Txt>
          </View>
        </PressRow>
      ))}
    </Rows>
  );
};
