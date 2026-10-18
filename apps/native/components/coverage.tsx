import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { ExternalLink } from "@/components/link-row";
import { Body, Mono } from "@/components/type";
import { joinMeta, plural, shortDate } from "@/lib/format";
import { blocName, blocOrder, sortBlocs, sourceKindNames } from "@/lib/labels";
import type { Report } from "@/lib/types";

const COVERED_OPACITY = 0.7;
const SILENT_OPACITY = 0.25;

const blocList = (blocs: readonly string[]): string =>
  sortBlocs(blocs).map(blocName).join(", ");

/** One square per bloc in a fixed order, filled where its outlets reported: the spread at a glance. */
export const BlocMap = ({ blocs }: { blocs: readonly string[] }) => {
  const covered = new Set(blocs);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Reported from ${blocList(blocs) || "no bloc yet"}`}
      className="flex-row items-center gap-[3px]"
    >
      {blocOrder.map((bloc) => (
        <View
          key={bloc}
          className={
            covered.has(bloc)
              ? "bg-foreground size-[7px]"
              : "border-foreground size-[7px] border"
          }
          style={{
            opacity: covered.has(bloc) ? COVERED_OPACITY : SILENT_OPACITY,
          }}
        />
      ))}
    </View>
  );
};

/** Bloc squares and "7 independent sources": the coverage of a card at a glance. */
export const BlocStrip = ({
  blocs,
  sources,
}: {
  blocs: readonly string[];
  sources: number;
}) => {
  const names = blocList(blocs);
  return (
    <View
      accessible
      accessibilityLabel={joinMeta([
        plural(sources, "independent source"),
        names ? `from ${names}` : null,
      ])}
      className="flex-row items-center gap-2"
    >
      <BlocMap blocs={blocs} />
      <Body className="text-muted text-[13px] leading-5">
        {plural(sources, "independent source")}
      </Body>
    </View>
  );
};

const Articles = ({ articles }: { articles: Report[] }) => {
  const [first] = articles;
  if (!first) {
    return null;
  }
  return (
    <View className="gap-1 py-2">
      <Body className="text-[15px] leading-6">
        <Text className="font-semibold">{first.sourceName}</Text>
        <Text className="text-muted text-[13px]">
          {"  "}
          {sourceKindNames[first.kind]}
        </Text>
      </Body>
      {articles.map((article) => (
        <ExternalLink
          key={article.documentId}
          url={article.url}
          label={`${first.sourceName}: ${article.title ?? "article"}`}
        >
          <View className="flex-row gap-2 py-1.5">
            <Body className="text-muted flex-1 text-[15px] leading-[22px]">
              {article.title ?? "Article"} ↗
            </Body>
            {article.publishedAt ? (
              <Mono className="pt-1 text-[10px]">
                {shortDate(article.publishedAt)}
              </Mono>
            ) : null}
          </View>
        </ExternalLink>
      ))}
    </View>
  );
};

/** A bloc and its outlets on one row; its articles open beneath it. */
const BlocRow = ({ bloc, outlets }: { bloc: string; outlets: Report[][] }) => {
  const [open, setOpen] = useState(false);
  const names = outlets.flatMap((articles) =>
    articles[0] ? [articles[0].sourceName] : []
  );
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${blocName(bloc)}: ${names.join(", ")}`}
        accessibilityHint="Shows the articles"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        className="min-h-12 flex-row items-center gap-3 py-2.5 active:opacity-60"
      >
        <Body className="w-28 text-base leading-6 font-semibold">
          {blocName(bloc)}
        </Body>
        <Body className="text-muted flex-1 text-[15px] leading-[22px]">
          {names.join(", ")}
        </Body>
        <Body className="text-muted text-sm">{open ? "▴" : "▾"}</Body>
      </Pressable>
      {open ? (
        <View className="pb-2 pl-3">
          {outlets.map((articles) => (
            <Articles key={articles[0]?.sourceId} articles={articles} />
          ))}
        </View>
      ) : null}
    </View>
  );
};

/** Blocs in order, each with its outlets and their articles, then the blocs not heard from yet. */
export const WhoIsReporting = ({ reports }: { reports: Report[] }) => {
  const byBloc = new Map<string, Map<string, Report[]>>();
  for (const report of reports) {
    const outlets = byBloc.get(report.bloc) ?? new Map<string, Report[]>();
    const articles = outlets.get(report.sourceId) ?? [];
    articles.push(report);
    outlets.set(report.sourceId, articles);
    byBloc.set(report.bloc, outlets);
  }
  const blocs = sortBlocs([...byBloc.keys()]);
  const silent = blocOrder.filter((bloc) => !byBloc.has(bloc));

  return (
    <View>
      {blocs.map((bloc) => (
        <BlocRow
          key={bloc}
          bloc={bloc}
          outlets={[...(byBloc.get(bloc)?.values() ?? [])]}
        />
      ))}
      {silent.length > 0 ? (
        <Body className="text-muted mt-3 text-sm leading-5">
          No reports yet from {silent.map(blocName).join(", ")}.
        </Body>
      ) : null}
    </View>
  );
};
