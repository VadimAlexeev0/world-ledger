import {
  compactNumber,
  figureText,
  formatDay,
  formatPartialDate,
  formatWhen,
  plural,
  relationName,
} from "@world-ledger/views/format";
import { standings } from "@world-ledger/views/standing";
import type { BlockView, Tile } from "@world-ledger/views/views/blocks";
import { blocName, roleWord } from "@world-ledger/views/vocabulary";
import { router } from "expo-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";

import { Txt } from "@/components/txt";
import { useNow } from "@/lib/now";
import { GUTTER, TILE_GAP, figure } from "@/lib/theme";

import {
  ClaimBlock,
  Eyebrow,
  PressRow,
  QuoteLine,
  Rows,
  joinParts,
} from "./detail";
import { entityHref, storyHref } from "./links";
import { StandingGlyph, StandingLabel } from "./marks";
import { usePeek } from "./peek";
import { Sheet } from "./sheet";
import { Chart, PlacesMap, TileView, captionOf } from "./tiles";

// The glance grid and the blocks behind it (design.md §5, §9: two columns on a phone). A tile
// shows a block, or one item of it, at a glance; a tap opens the whole block in a sheet. At a
// glance only disputed and doubtful are flagged (§3).

// Small tiles pair up; anything larger takes the row (§9: the tile grid uses 2 columns).
const isHalf = (tile: Tile): boolean =>
  tile.sizes[0] === "S" || tile.sizes[0] === "M";

const TileCard = ({
  tile,
  width,
  onOpen,
}: {
  tile: Tile;
  width: number;
  onOpen: () => void;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={`${captionOf(tile.content)}, open in full`}
    onPress={onOpen}
    style={{ width }}
    className="active:opacity-80"
  >
    <TileView tile={tile} width={width} glyph="+" />
  </Pressable>
);

export const blockTitle = (block: BlockView): string => {
  switch (block.kind) {
    case "facts": {
      return block.title;
    }
    case "analysis": {
      return "Analysis";
    }
    case "sources": {
      return "Coverage";
    }
    default: {
      return block.caption;
    }
  }
};

/** Who reported it, by bloc, and which blocs are silent. */
export const Coverage = ({
  outlets,
  silent,
}: {
  outlets: readonly {
    source: { id: string; name: string; bloc: string };
    documents: number;
    claims: number;
  }[];
  silent: readonly string[];
}): ReactNode => (
  <View className="gap-3">
    <Rows>
      {outlets.map((o) => (
        <View
          key={o.source.id}
          className="flex-row items-center justify-between gap-3 py-2.5"
        >
          <View style={{ flex: 1 }}>
            <Txt t="callout">{o.source.name}</Txt>
            <Txt t="footnote" color="rd-ink-3">
              {blocName(o.source.bloc)}
            </Txt>
          </View>
          <Txt t="footnote" color="rd-ink-2">
            {joinParts([
              plural(o.documents, "report", "reports"),
              plural(o.claims, "claim", "claims"),
            ])}
          </Txt>
        </View>
      ))}
    </Rows>
    {silent.length > 0 && (
      <View className="gap-0.5">
        <Eyebrow>Not heard from</Eyebrow>
        <Txt t="callout" color="rd-ink-2">
          {silent.map(blocName).join(", ")}
        </Txt>
      </View>
    )}
  </View>
);

/** A block in full, as a sheet shows it. */
export const BlockFull = ({
  block,
  onLeave,
}: {
  block: BlockView;
  // Called before the sheet navigates away.
  onLeave: () => void;
}) => {
  const { width } = useWindowDimensions();
  const peek = usePeek();
  const now = useNow();
  const go = (href: Parameters<typeof router.push>[0]) => {
    onLeave();
    router.push(href);
  };
  const inner = width - GUTTER * 2;
  switch (block.kind) {
    case "key_figures": {
      return (
        <Rows>
          {block.items.map((item) => (
            <View key={item.claim.id} className="gap-1 py-3">
              <Txt t="label" color="rd-ink-3">
                {item.label}
              </Txt>
              <Txt style={figure("figure-s")}>{figureText(item.claim)}</Txt>
              <ClaimBlock claim={item.claim} />
            </View>
          ))}
        </Rows>
      );
    }
    case "figures_over_time": {
      return (
        <View className="gap-3">
          <Txt t="callout" color="rd-ink-2">
            {block.measure}
          </Txt>
          <Chart series={block.series} width={inner} height={180} />
          <Rows>
            {block.series.flatMap((s) =>
              s.points.map((p) => (
                <PressRow
                  key={p.claimId}
                  label={`${s.name}, ${formatDay(p.at)}`}
                  onPress={() => peek({ type: "claim", id: p.claimId })}
                >
                  <View className="flex-row items-center justify-between gap-3 py-2">
                    <Txt t="footnote" color="rd-ink-2" style={{ flex: 1 }}>
                      {joinParts([s.name, formatDay(p.at)])}
                    </Txt>
                    <StandingGlyph standing={p.standing} size={8} />
                    <Txt t="callout" weight={600}>
                      {compactNumber(p.value)}
                    </Txt>
                  </View>
                </PressRow>
              ))
            )}
          </Rows>
        </View>
      );
    }
    case "timeline": {
      return (
        <Rows>
          {block.entries.map((e) => (
            <PressRow
              key={e.eventId}
              label={e.headline}
              onPress={() =>
                go({
                  pathname: "/stories/[id]",
                  params: { id: e.storyId, event: e.eventId },
                })
              }
            >
              <View className="gap-0.5 py-2.5">
                <Txt t="label" color="rd-ink-3">
                  {joinParts([
                    formatWhen(e.when, now),
                    e.place,
                    e.scheduled ? "Scheduled" : null,
                  ])}
                </Txt>
                <Txt t="callout">{e.headline}</Txt>
                <StandingLabel standing={e.standing} />
              </View>
            </PressRow>
          ))}
        </Rows>
      );
    }
    case "whats_next": {
      return (
        <Rows>
          {block.items.map((n) => (
            <PressRow
              key={`${n.at}${n.label}`}
              label={n.label}
              onPress={() => {
                const [first] = n.claimIds;
                if (first) {
                  peek({ type: "claim", id: first });
                }
              }}
            >
              <View className="gap-0.5 py-2.5">
                <Txt t="label" color="rd-ink-3">
                  {formatPartialDate(n.at)}
                </Txt>
                <Txt t="callout">{n.label}</Txt>
                <StandingLabel standing={n.standing} />
              </View>
            </PressRow>
          ))}
        </Rows>
      );
    }
    case "rival_accounts": {
      return (
        <View className="gap-5">
          {block.disputes.map((d) => (
            <View key={d.question} className="gap-1">
              <Txt t="headline">{d.question}</Txt>
              <Rows>
                {d.accounts.map((a) => (
                  <View key={a.claim.id} className="pt-2">
                    <Eyebrow>{a.party}</Eyebrow>
                    <ClaimBlock claim={a.claim} />
                  </View>
                ))}
              </Rows>
            </View>
          ))}
        </View>
      );
    }
    case "quotes": {
      return (
        <View className="gap-5 py-2">
          {block.quotes.map((q) => (
            <QuoteLine key={q.assertionId} evidence={q} />
          ))}
        </View>
      );
    }
    case "map": {
      return (
        <View className="gap-3">
          <PlacesMap places={block.places} width={inner} height={220} />
          <Rows>
            {block.places.map((p) => (
              <PressRow
                key={p.entityId}
                label={p.label}
                onPress={() => go(entityHref(p.entityId))}
              >
                <View className="flex-row items-center justify-between py-2.5">
                  <Txt t="callout">{p.label}</Txt>
                  <Txt t="footnote" color="rd-ink-3">
                    {plural(p.eventIds.length, "event", "events")}
                  </Txt>
                </View>
              </PressRow>
            ))}
          </Rows>
        </View>
      );
    }
    case "actors": {
      return (
        <Rows>
          {block.edges.map((r) => (
            <PressRow
              key={r.id}
              label={`${r.subject.name} ${relationName(r.type)} ${r.object.name}`}
              onPress={() => peek({ type: "relation", id: r.id })}
            >
              <View className="gap-1 py-2.5">
                <Txt t="callout">
                  {r.subject.name}{" "}
                  <Txt t="callout" color="rd-ink-3">
                    {relationName(r.type)}
                  </Txt>{" "}
                  {r.object.name}
                </Txt>
                <StandingLabel standing={r.standing} />
              </View>
            </PressRow>
          ))}
        </Rows>
      );
    }
    case "facts":
    case "analysis": {
      return (
        <Rows>
          {block.sentences.map((s) => (
            <PressRow
              key={
                s.claimIds.join(",") || s.segments.map((x) => x.text).join("")
              }
              label="What this rests on"
              onPress={() => {
                if (s.claimIds.length > 0) {
                  peek({ type: "sentence", claimIds: s.claimIds.slice(0, 24) });
                }
              }}
            >
              <View className="gap-1 py-2.5">
                <Txt t="callout">{s.segments.map((x) => x.text).join("")}</Txt>
                <StandingLabel standing={s.standing} />
              </View>
            </PressRow>
          ))}
        </Rows>
      );
    }
    case "sources": {
      return <Coverage outlets={block.outlets} silent={block.silentBlocs} />;
    }
    case "arc": {
      return (
        <Rows>
          {block.stories.map((s) => (
            <PressRow
              key={s.id}
              label={s.title}
              onPress={() => go(storyHref(s.id))}
            >
              <View className="gap-0.5 py-2.5">
                <Txt t="label" color="rd-ink-3">
                  {joinParts([
                    `${formatDay(s.start)} – ${formatDay(s.end)}`,
                    plural(s.events, "event", "events"),
                  ])}
                </Txt>
                <Txt t="callout">{s.title}</Txt>
              </View>
            </PressRow>
          ))}
        </Rows>
      );
    }
    case "news": {
      return (
        <Rows>
          {block.stories.map((s) => (
            <PressRow
              key={s.id}
              label={s.title}
              onPress={() => go(storyHref(s.id))}
            >
              <View className="gap-0.5 py-2.5">
                <Txt t="label" color="rd-ink-3">
                  {joinParts([roleWord(s.role), formatDay(s.updatedAt)])}
                </Txt>
                <Txt t="callout">{s.title}</Txt>
              </View>
            </PressRow>
          ))}
        </Rows>
      );
    }
    default: {
      return (
        <View className="gap-3">
          <Txt t="callout" color="rd-ink-2">
            {`${block.name}: ${plural(block.record.total, "claim", "claims")} on record`}
          </Txt>
          <Rows>
            {standings
              .filter((s) => (block.record.counts[s] ?? 0) > 0)
              .map((s) => (
                <View
                  key={s}
                  className="flex-row items-center justify-between py-2.5"
                >
                  <StandingLabel standing={s} />
                  <Txt t="callout" weight={600}>
                    {block.record.counts[s] ?? 0}
                  </Txt>
                </View>
              ))}
          </Rows>
        </View>
      );
    }
  }
};

/** The glance grid: the subject's visual blocks as tiles, two to a row, each opening its block. */
export const Glance = ({
  tiles,
  blocks,
}: {
  tiles: readonly Tile[];
  blocks: readonly BlockView[];
}) => {
  const { width } = useWindowDimensions();
  const [open, setOpen] = useState<number | null>(null);
  if (tiles.length === 0) {
    return null;
  }
  const full = width - GUTTER * 2;
  const half = (full - TILE_GAP) / 2;
  const block = open === null ? undefined : blocks[open];
  return (
    <View className="flex-row flex-wrap" style={{ gap: TILE_GAP }}>
      {tiles.map((tile) => (
        <TileCard
          key={tile.id}
          tile={tile}
          width={isHalf(tile) ? half : full}
          onOpen={() => setOpen(tile.block)}
        />
      ))}
      <Sheet
        open={block !== undefined}
        onClose={() => setOpen(null)}
        title={block ? blockTitle(block) : ""}
      >
        {block && <BlockFull block={block} onLeave={() => setOpen(null)} />}
      </Sheet>
    </View>
  );
};
