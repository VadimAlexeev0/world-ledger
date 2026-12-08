import {
  compactNumber,
  dateLeaf,
  figureText,
  formatDay,
  plural,
  quotation,
  relationName,
} from "@world-ledger/views/format";
import { layoutSeries } from "@world-ledger/views/geometry/chart";
import { layoutMap } from "@world-ledger/views/geometry/map";
import { isAlarm } from "@world-ledger/views/standing";
import type { Standing } from "@world-ledger/views/standing";
import type { Tile, TileContent } from "@world-ledger/views/views/blocks";
import { blocName, roleWord } from "@world-ledger/views/vocabulary";
import type { ReactNode } from "react";
import { View } from "react-native";
import Svg, { Circle, G, Line, Path } from "react-native-svg";

import { Txt } from "@/components/txt";
import { figure, radius, useColors } from "@/lib/theme";

import { StandingGlyph } from "./marks";

// Tiles as the web draws them (apps/web/src/reading/tiles): a label, the content set large and
// bold, and a round notch in the corner that says the tile opens (design.md §5). At a glance only
// disputed and doubtful are flagged (§3).

const PAD = 18;
const ROWS = 3;
const NOTCH = 28;
const SERIES = ["series-a", "series-b", "series-c"] as const;

export const captionOf = (c: TileContent): string => {
  switch (c.kind) {
    case "figure": {
      return c.label;
    }
    case "coverage": {
      return "Who reported it";
    }
    default: {
      return c.caption;
    }
  }
};

const Alarm = ({ standing }: { standing: Standing }) =>
  isAlarm(standing) ? <StandingGlyph standing={standing} size={9} /> : null;

/** The corner notch: an arrow where the tile leads on, a plus where it opens a sheet. */
const Notch = ({ glyph }: { glyph: "→" | "+" }) => {
  const colors = useColors();
  return (
    <View
      style={{
        position: "absolute",
        right: 12,
        bottom: 12,
        width: NOTCH,
        height: NOTCH,
        borderRadius: NOTCH / 2,
        backgroundColor: colors["rd-bg"],
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Txt t="callout" weight={600} style={{ lineHeight: 18 }}>
        {glyph}
      </Txt>
    </View>
  );
};

export const TileFrame = ({
  title,
  glyph,
  children,
  minHeight,
}: {
  title: string;
  glyph?: "→" | "+";
  children: ReactNode;
  minHeight?: number;
}) => {
  const colors = useColors();
  return (
    <View
      style={{
        minHeight,
        padding: PAD,
        paddingBottom: glyph ? PAD + 22 : PAD,
        borderRadius: radius.tile,
        backgroundColor: colors["rd-tile"],
        gap: 12,
      }}
    >
      <Txt t="label" color="rd-ink-2" numberOfLines={1}>
        {title}
      </Txt>
      {children}
      {glyph && <Notch glyph={glyph} />}
    </View>
  );
};

export const Chart = ({
  series,
  width,
  height,
}: {
  series: { name: string; points: { at: number; value: number }[] }[];
  width: number;
  height: number;
}) => {
  const colors = useColors();
  const chart = layoutSeries(series, width, height, {
    top: 6,
    right: 6,
    bottom: 6,
    left: 6,
  });
  return (
    <Svg width={width} height={height}>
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
      {chart.series.map((s, i) => {
        const colour = colors[SERIES[i % SERIES.length] ?? "series-a"];
        return (
          <G key={series[i]?.name ?? i}>
            <Path d={s.d} stroke={colour} strokeWidth={2.5} fill="none" />
            {s.points.map((p) => (
              <Circle key={`${p.x}`} cx={p.x} cy={p.y} r={3} fill={colour} />
            ))}
          </G>
        );
      })}
    </Svg>
  );
};

export const PlacesMap = ({
  places,
  width,
  height,
}: {
  places: readonly { coords: [number, number]; label: string }[];
  width: number;
  height: number;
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
          r={5}
          fill={colors["rd-accent"]}
          stroke={colors["rd-bg"]}
          strokeWidth={2}
        />
      ))}
    </Svg>
  );
};

/** Two columns: a short grey lead (a date) and a bold line. */
const LeadRow = ({
  lead,
  text,
  lines = 1,
}: {
  lead: string;
  text: string;
  lines?: number;
}) => (
  <View className="flex-row items-baseline gap-3">
    <Txt t="footnote" color="rd-ink-3" style={{ width: 54 }}>
      {lead}
    </Txt>
    <Txt t="callout" weight={600} numberOfLines={lines} style={{ flex: 1 }}>
      {text}
    </Txt>
  </View>
);

const Dispute = ({
  content,
}: {
  content: Extract<TileContent, { kind: "dispute" }>;
}) => {
  const colors = useColors();
  return (
    <View className="gap-3">
      <Txt t="headline" numberOfLines={3}>
        {content.question}
      </Txt>
      {content.accounts.slice(0, 2).map((a) => (
        <View
          key={a.claim.id}
          className="gap-0.5 pl-3"
          style={{ borderLeftWidth: 1, borderLeftColor: colors["rd-hair-2"] }}
        >
          <Txt t="label" numberOfLines={1}>
            {a.party}
          </Txt>
          <Txt t="footnote" color="rd-ink-2" numberOfLines={2}>
            {a.claim.proposition}
          </Txt>
        </View>
      ))}
    </View>
  );
};

const FigureFace = ({
  content,
}: {
  content: Extract<TileContent, { kind: "figure" }>;
}) => {
  const { claim } = content;
  const by = claim.asserters[0]?.label ?? claim.sources[0]?.name ?? "";
  return (
    <View className="gap-2">
      <Txt style={figure("figure-l")} numberOfLines={1} adjustsFontSizeToFit>
        {figureText(claim)}
      </Txt>
      <Txt t="callout" color="rd-ink-2" numberOfLines={2}>
        {claim.proposition}
      </Txt>
      <View className="flex-row items-center gap-1.5">
        <Alarm standing={claim.standing} />
        {by ? (
          <Txt t="footnote" color="rd-ink-3" numberOfLines={1}>
            {`Per ${by}`}
          </Txt>
        ) : null}
      </View>
    </View>
  );
};

const NextFace = ({
  content,
}: {
  content: Extract<TileContent, { kind: "whats_next" }>;
}) => {
  const [first, ...rest] = content.items;
  if (!first) {
    return null;
  }
  const [big, small] = dateLeaf(first.at, first.precision);
  return (
    <View className="gap-3">
      <View className="flex-row items-baseline gap-1.5">
        <Txt style={figure("figure-m")}>{big}</Txt>
        <Txt t="headline" color="rd-ink-2">
          {small}
        </Txt>
      </View>
      <Txt t="callout" weight={600} numberOfLines={2}>
        {first.label}
      </Txt>
      {rest.slice(0, ROWS - 1).map((n) => (
        <LeadRow
          key={`${n.at}${n.label}`}
          lead={dateLeaf(n.at, n.precision).join(" ")}
          text={n.label}
        />
      ))}
    </View>
  );
};

const ActorsFace = ({
  content,
}: {
  content: Extract<TileContent, { kind: "actors" }>;
}) => {
  const shown = content.edges.slice(0, 2);
  const rest = content.edges.length - shown.length;
  return (
    <View className="gap-3">
      {shown.map((r) => (
        <View key={r.id} className="gap-0.5">
          <Txt t="callout" weight={600} numberOfLines={1}>
            {r.subject.name}
          </Txt>
          <Txt t="callout" color="rd-ink-2" numberOfLines={1}>
            {"└ "}
            {relationName(r.type)}{" "}
            <Txt t="callout" weight={600}>
              {r.object.name}
            </Txt>
          </Txt>
        </View>
      ))}
      {rest > 0 && (
        <Txt t="footnote" color="rd-ink-2" style={{ textAlign: "center" }}>
          {plural(rest, "more relation", "more relations")}
        </Txt>
      )}
    </View>
  );
};

/** What a tile draws. `width` is the room inside its padding. */
export const TileFace = ({
  content,
  width,
}: {
  content: TileContent;
  width: number;
}) => {
  switch (content.kind) {
    case "figure": {
      return <FigureFace content={content} />;
    }
    case "figures_over_time": {
      const last = content.series[0]?.points.at(-1);
      return (
        <View className="gap-2">
          {last && (
            <Txt style={figure("figure-s")}>{compactNumber(last.value)}</Txt>
          )}
          <Txt t="footnote" color="rd-ink-2" numberOfLines={1}>
            {content.measure}
          </Txt>
          <Chart series={content.series} width={width} height={110} />
        </View>
      );
    }
    case "timeline": {
      return (
        <View className="gap-3">
          {content.entries
            .slice(-ROWS)
            .toReversed()
            .map((e) => (
              <LeadRow
                key={e.eventId}
                lead={formatDay(e.when.at)}
                text={e.headline}
              />
            ))}
        </View>
      );
    }
    case "whats_next": {
      return <NextFace content={content} />;
    }
    case "dispute": {
      return <Dispute content={content} />;
    }
    case "quote": {
      const q = content.quote;
      return (
        <View className="gap-3">
          <Txt t="title-3" weight={500} numberOfLines={5}>
            {quotation(q.translation ?? q.quote)}
          </Txt>
          <View>
            <Txt t="label" numberOfLines={1}>
              {q.party.label}
            </Txt>
            <Txt t="footnote" color="rd-ink-3" numberOfLines={1}>
              {`${q.source.name}, ${blocName(q.source.bloc)}`}
            </Txt>
          </View>
        </View>
      );
    }
    case "map": {
      return <PlacesMap places={content.places} width={width} height={150} />;
    }
    case "actors": {
      return <ActorsFace content={content} />;
    }
    case "coverage": {
      const blocs = new Set(content.outlets.map((o) => o.source.bloc));
      return (
        <View className="gap-1">
          <Txt style={figure("figure-l")}>{content.outlets.length}</Txt>
          <Txt t="callout" color="rd-ink-2">
            {`${content.outlets.length === 1 ? "outlet" : "outlets"} in ${plural(blocs.size, "region", "regions")}`}
          </Txt>
        </View>
      );
    }
    case "arc": {
      return (
        <View className="gap-3">
          {content.stories
            .slice(-ROWS)
            .toReversed()
            .map((s) => (
              <LeadRow key={s.id} lead={formatDay(s.end)} text={s.title} />
            ))}
        </View>
      );
    }
    case "news": {
      return (
        <View className="gap-3">
          {content.stories.slice(0, ROWS).map((s) => (
            <View key={s.id}>
              <Txt t="callout" weight={600} numberOfLines={1}>
                {s.title}
              </Txt>
              <Txt t="footnote" color="rd-ink-3" numberOfLines={1}>
                {roleWord(s.role)}
              </Txt>
            </View>
          ))}
        </View>
      );
    }
    default: {
      return (
        <View className="gap-1">
          <Txt style={figure("figure-l")}>{content.record.total}</Txt>
          <Txt t="callout" color="rd-ink-2">
            {content.record.total === 1
              ? "claim on record"
              : "claims on record"}
          </Txt>
        </View>
      );
    }
  }
};

/** A tile, framed. */
export const TileView = ({
  tile,
  width,
  glyph,
}: {
  tile: Tile;
  width: number;
  glyph?: "→" | "+";
}) => (
  <TileFrame title={captionOf(tile.content)} glyph={glyph}>
    <TileFace content={tile.content} width={width - PAD * 2} />
  </TileFrame>
);
