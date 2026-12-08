import {
  compactNumber,
  figureText,
  formatDay,
  formatPartialDate,
  formatWhen,
  plural,
  quoted,
  relationName,
} from "@world-ledger/views/format";
import { layoutSeries } from "@world-ledger/views/geometry/chart";
import { layoutMap } from "@world-ledger/views/geometry/map";
import { isAlarm, standings } from "@world-ledger/views/standing";
import type {
  BlockView,
  Tile,
  TileContent,
} from "@world-ledger/views/views/blocks";
import { blocName } from "@world-ledger/views/vocabulary";
import { router } from "expo-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import Svg, { Circle, Line, Path } from "react-native-svg";

import { Txt } from "@/components/txt";
import { useNow } from "@/lib/now";
import { GUTTER, TILE_GAP, figure, radius, useColors } from "@/lib/theme";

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

// The glance grid and the blocks behind it (design.md §5, §9: two columns on a phone). A tile
// shows a block, or one item of it, at a glance; a tap opens the whole block in a sheet. At a
// glance only disputed and doubtful are flagged (§3).

const PREVIEW_ROWS = 3;
const CHART_HEIGHT = 120;
const MAP_HEIGHT = 150;
const SERIES = ["series-a", "series-b", "series-c"] as const;

export const captionOf = (c: TileContent): string => {
  switch (c.kind) {
    case "figure": {
      return c.label;
    }
    case "coverage": {
      return "Coverage";
    }
    default: {
      return c.caption;
    }
  }
};

const Alarm = ({ standing }: { standing: (typeof standings)[number] }) =>
  isAlarm(standing) ? <StandingGlyph standing={standing} size={9} /> : null;

const Chart = ({
  series,
  width,
}: {
  series: { name: string; points: { at: number; value: number }[] }[];
  width: number;
}) => {
  const colors = useColors();
  const chart = layoutSeries(series, width, CHART_HEIGHT, {
    top: 8,
    right: 8,
    bottom: 8,
    left: 8,
  });
  return (
    <Svg width={width} height={CHART_HEIGHT}>
      {chart.yTicks.map((t) => (
        <Line
          key={t.value}
          x1={chart.plot.left}
          x2={chart.plot.right}
          y1={t.y}
          y2={t.y}
          stroke={colors["rd-hair"]}
        />
      ))}
      {chart.series.map((s, i) => (
        <Path
          key={series[i]?.name ?? i}
          d={s.d}
          stroke={colors[SERIES[i % SERIES.length] ?? "series-a"]}
          strokeWidth={2}
          fill="none"
        />
      ))}
      {chart.series.flatMap((s, i) =>
        s.points.map((p) => (
          <Circle
            key={`${i}:${p.x}`}
            cx={p.x}
            cy={p.y}
            r={2.5}
            fill={colors[SERIES[i % SERIES.length] ?? "series-a"]}
          />
        ))
      )}
    </Svg>
  );
};

const MapView = ({
  places,
  width,
  height = MAP_HEIGHT,
}: {
  places: { coords: [number, number]; label: string }[];
  width: number;
  height?: number;
}) => {
  const colors = useColors();
  if (places.length === 0) {
    return null;
  }
  const map = layoutMap(
    places.map((p) => p.coords),
    width,
    height,
    16
  );
  return (
    <Svg width={width} height={height}>
      {map.countries.map((c) => (
        <Path
          key={c.id}
          d={c.d}
          fill={colors[c.marked ? "rd-land-marked" : "rd-land"]}
          stroke={colors["rd-border"]}
          strokeWidth={0.6}
        />
      ))}
      {map.points.map((p, i) => (
        <Circle
          key={places[i]?.label ?? i}
          cx={p.x}
          cy={p.y}
          r={4}
          fill={colors["rd-accent"]}
          stroke={colors["rd-bg"]}
          strokeWidth={1.5}
        />
      ))}
    </Svg>
  );
};

/** What a tile draws, small. */
export const TileFace = ({
  content,
  width,
}: {
  content: TileContent;
  width: number;
}) => {
  switch (content.kind) {
    case "figure": {
      return (
        <View className="gap-1">
          <Txt
            style={figure("figure-xs")}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {figureText(content.claim)}
          </Txt>
          <Txt t="footnote" color="rd-ink-2" numberOfLines={3}>
            {content.claim.quantity?.measure ?? content.claim.proposition}
          </Txt>
          <Alarm standing={content.claim.standing} />
        </View>
      );
    }
    case "figures_over_time": {
      return (
        <View className="gap-1">
          <Txt t="footnote" color="rd-ink-2" numberOfLines={1}>
            {content.measure}
          </Txt>
          <Chart series={content.series} width={width} />
        </View>
      );
    }
    case "timeline": {
      return (
        <View className="gap-1.5">
          {content.entries.slice(-PREVIEW_ROWS).map((e) => (
            <View key={e.eventId} className="flex-row gap-1.5">
              <Txt t="footnote" color="rd-ink-3">
                {formatDay(e.when.at)}
              </Txt>
              <Txt t="footnote" numberOfLines={2} style={{ flex: 1 }}>
                {e.headline}
              </Txt>
            </View>
          ))}
        </View>
      );
    }
    case "whats_next": {
      return (
        <View className="gap-1.5">
          {content.items.slice(0, PREVIEW_ROWS).map((n) => (
            <View key={`${n.at}${n.label}`}>
              <Txt t="label" color="rd-ink-3">
                {formatPartialDate(n.at)}
              </Txt>
              <Txt t="footnote" numberOfLines={2}>
                {n.label}
              </Txt>
            </View>
          ))}
        </View>
      );
    }
    case "dispute": {
      return (
        <View className="gap-1.5">
          <Txt t="callout" weight={500} numberOfLines={3}>
            {content.question}
          </Txt>
          {content.accounts.slice(0, 2).map((a) => (
            <Txt
              key={a.claim.id}
              t="footnote"
              color="rd-ink-2"
              numberOfLines={2}
            >
              <Txt t="footnote" weight={600}>
                {a.party}:{" "}
              </Txt>
              {a.claim.proposition}
            </Txt>
          ))}
        </View>
      );
    }
    case "quote": {
      return (
        <View className="gap-1.5">
          <Txt t="callout" numberOfLines={5}>
            {quoted(content.quote.translation ?? content.quote.quote)}
          </Txt>
          <Txt t="footnote" color="rd-ink-3" numberOfLines={1}>
            {content.quote.party.label}
          </Txt>
        </View>
      );
    }
    case "map": {
      return <MapView places={content.places} width={width} height={110} />;
    }
    case "actors": {
      return (
        <View className="gap-1">
          {content.nodes.slice(0, 4).map((n) => (
            <Txt key={n.id} t="footnote" numberOfLines={1}>
              {n.name}
            </Txt>
          ))}
          <Txt t="footnote" color="rd-ink-3">
            {plural(content.edges.length, "relation", "relations")}
          </Txt>
        </View>
      );
    }
    case "coverage": {
      const blocs = new Set(content.outlets.map((o) => o.source.bloc));
      return (
        <View className="gap-1">
          <Txt style={figure("figure-xs")}>{content.outlets.length}</Txt>
          <Txt t="footnote" color="rd-ink-2">
            {`${plural(content.outlets.length, "outlet", "outlets")} in ${plural(blocs.size, "region", "regions")}`}
          </Txt>
        </View>
      );
    }
    case "arc": {
      return (
        <View className="gap-1.5">
          {content.stories.slice(-PREVIEW_ROWS).map((s) => (
            <Txt key={s.id} t="footnote" numberOfLines={2}>
              {s.title}
            </Txt>
          ))}
        </View>
      );
    }
    case "news": {
      return (
        <View className="gap-1.5">
          {content.stories.slice(0, PREVIEW_ROWS).map((s) => (
            <Txt key={s.id} t="footnote" numberOfLines={2}>
              {s.title}
            </Txt>
          ))}
        </View>
      );
    }
    default: {
      return (
        <View className="gap-1">
          <Txt style={figure("figure-xs")}>{content.record.total}</Txt>
          <Txt t="footnote" color="rd-ink-2">
            {plural(
              content.record.total,
              "claim on record",
              "claims on record"
            )}
          </Txt>
        </View>
      );
    }
  }
};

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
}) => {
  const colors = useColors();
  const inner = width - 32;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${captionOf(tile.content)}, open in full`}
      onPress={onOpen}
      style={{
        width,
        minHeight: 150,
        padding: 16,
        borderRadius: radius.tile,
        backgroundColor: colors["rd-tile"],
        gap: 8,
      }}
      className="active:opacity-80"
    >
      <Txt t="label" color="rd-ink-3" numberOfLines={1}>
        {captionOf(tile.content)}
      </Txt>
      <TileFace content={tile.content} width={inner} />
    </Pressable>
  );
};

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
          <Chart series={block.series} width={inner} />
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
          <MapView places={block.places} width={inner} height={220} />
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
                  {joinParts([s.role, formatDay(s.updatedAt)])}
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
