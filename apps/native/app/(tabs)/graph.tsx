import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { relationName } from "@world-ledger/views/format";
import { fitGraph, trimEdge } from "@world-ledger/views/geometry/graph";
import { isAlarm } from "@world-ledger/views/standing";
import type { GraphView } from "@world-ledger/views/views/entity";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, G, Line, Text as SvgText } from "react-native-svg";

import { Txt } from "@/components/txt";
import { FAMILY, GUTTER, useColors } from "@/lib/theme";
import { PressRow, QuietButton, Rows } from "@/reading/detail";
import { entityHref } from "@/reading/links";
import { StandingGlyph } from "@/reading/marks";
import { Button, Centered, StatusShade } from "@/reading/page";
import { usePeek } from "@/reading/peek";
import { orpc } from "@/utils/orpc";

// The web of relations around one entity (product.md §3.7). Positions come settled from the server
// (design.md §11.3: too costly for a phone); the phone only fits them to its box. On a phone the
// panel sits below the web (design.md §9). A tap on an entity centres the web on it.

const BOX_SHARE = 0.48;
const NODE = 7;
const CENTRE = 10;
const LABEL_CHARS = 18;
const INSETS = { top: 28, right: 44, bottom: 28, left: 44 };

const short = (name: string): string =>
  name.length > LABEL_CHARS ? `${name.slice(0, LABEL_CHARS - 1)}…` : name;

const Web = ({
  graph,
  width,
  height,
  onPick,
}: {
  graph: GraphView;
  width: number;
  height: number;
  onPick: (id: string) => void;
}) => {
  const colors = useColors();
  const ids = graph.nodes.map((n) => n.id);
  const settled = new Map(Object.entries(graph.positions));
  const at = fitGraph(settled, ids, width, height, INSETS);
  const centre = graph.center.id;
  return (
    <Svg
      width={width}
      height={height}
      accessibilityLabel={`Relations around ${graph.center.name}`}
    >
      {graph.edges.map((e) => {
        const a = at.get(e.subject.id);
        const b = at.get(e.object.id);
        if (!a || !b) {
          return null;
        }
        const [p, q] = trimEdge(a, b, NODE + 2);
        const alarm = isAlarm(e.standing);
        return (
          <Line
            key={e.id}
            x1={p.x}
            y1={p.y}
            x2={q.x}
            y2={q.y}
            stroke={colors[alarm ? "st-disputed" : "rd-hair-2"]}
            strokeWidth={alarm ? 1.5 : 1}
          />
        );
      })}
      {graph.nodes.map((n) => {
        const p = at.get(n.id);
        if (!p) {
          return null;
        }
        const main = n.id === centre;
        return (
          <G key={n.id} onPress={() => onPick(n.id)}>
            {/* A larger clear disc takes the tap: the dot alone is too small for a finger. */}
            <Circle cx={p.x} cy={p.y} r={22} fill="transparent" />
            <Circle
              cx={p.x}
              cy={p.y}
              r={main ? CENTRE : NODE}
              fill={colors[main ? "rd-accent" : "rd-ink-3"]}
              stroke={colors["rd-bg"]}
              strokeWidth={2}
            />
            <SvgText
              x={p.x}
              y={p.y + (main ? CENTRE : NODE) + 13}
              fontSize={11}
              fontFamily={FAMILY}
              fontWeight={main ? "600" : "400"}
              fill={colors[main ? "rd-ink" : "rd-ink-2"]}
              textAnchor="middle"
            >
              {short(n.name)}
            </SvgText>
          </G>
        );
      })}
    </Svg>
  );
};

const Panel = ({ graph }: { graph: GraphView }) => {
  const peek = usePeek();
  const centre = graph.center;
  const own = graph.edges.filter(
    (e) => e.subject.id === centre.id || e.object.id === centre.id
  );
  return (
    <View style={{ paddingHorizontal: GUTTER, gap: 8 }}>
      <Txt t="title-3" accessibilityRole="header">
        {centre.name}
      </Txt>
      {centre.line && (
        <Txt t="callout" color="rd-ink-2">
          {`${centre.line.charAt(0).toUpperCase()}${centre.line.slice(1)}`}
        </Txt>
      )}
      <QuietButton
        label="Open the page"
        kind="link"
        onPress={() => router.push(entityHref(centre.id))}
      />
      <Rows>
        {own.map((r) => (
          <PressRow
            key={r.id}
            label={`${r.subject.name} ${relationName(r.type)} ${r.object.name}`}
            onPress={() => peek({ type: "relation", id: r.id })}
          >
            <View className="flex-row items-center gap-2 py-2">
              <Txt t="callout" style={{ flex: 1 }}>
                {r.subject.name}{" "}
                <Txt t="callout" color="rd-ink-3">
                  {relationName(r.type)}
                </Txt>{" "}
                {r.object.name}
              </Txt>
              {r.standing !== "established" && (
                <StandingGlyph standing={r.standing} size={9} />
              )}
            </View>
          </PressRow>
        ))}
      </Rows>
    </View>
  );
};

const Graph = () => {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const params = useLocalSearchParams<{ center?: string }>();
  // A link from a story or a page names the centre; a tap here moves it, until the next link.
  const [picked, setPicked] = useState<{ from?: string; id: string } | null>(
    null
  );
  const center =
    picked && picked.from === params.center ? picked.id : params.center;
  const query = useQuery({
    ...orpc.reader.graph.queryOptions({
      input: center ? { center } : {},
    }),
    placeholderData: keepPreviousData,
  });
  if (query.isPending) {
    return (
      <Centered>
        <ActivityIndicator />
      </Centered>
    );
  }
  if (query.isError) {
    return (
      <Centered>
        <Txt t="callout" color="rd-ink-2" style={{ textAlign: "center" }}>
          The graph could not be loaded. Check the connection and try again.
        </Txt>
        <Button label="Try again" onPress={() => query.refetch()} />
      </Centered>
    );
  }
  const graph = query.data;
  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        style={{ flex: 1, backgroundColor: colors["rd-bg"] }}
        contentContainerStyle={{
          paddingTop: insets.top + 12,
          paddingBottom: 48,
        }}
      >
        <View style={{ paddingHorizontal: GUTTER }}>
          <Txt t="title-1" accessibilityRole="header">
            Graph
          </Txt>
          <Txt t="footnote" color="rd-ink-3">
            Tap an entity to centre the web on it.
          </Txt>
        </View>
        <Web
          graph={graph}
          width={width}
          height={Math.round(height * BOX_SHARE)}
          onPick={(id) => setPicked({ from: params.center, id })}
        />
        {query.isFetching && <ActivityIndicator style={{ marginBottom: 8 }} />}
        <Panel graph={graph} />
      </ScrollView>
      <StatusShade />
    </View>
  );
};

export default Graph;
