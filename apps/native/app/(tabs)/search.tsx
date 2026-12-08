import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { formatWhen } from "@world-ledger/views/format";
import { isAlarm } from "@world-ledger/views/standing";
import type { SearchKind, SearchView } from "@world-ledger/views/views/search";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Txt } from "@/components/txt";
import { useNow } from "@/lib/now";
import { GUTTER, radius, type, useColors } from "@/lib/theme";
import { PressRow, Rows, joinParts } from "@/reading/detail";
import { hrefOf } from "@/reading/links";
import { StandingGlyph } from "@/reading/marks";
import { EmptyLine, StatusShade } from "@/reading/page";
import { orpc } from "@/utils/orpc";

// Search (design.md §5.2), as the web's results page groups it (apps/web/src/reading/pages/
// search.tsx): stories, people and places, events, claims.

const GROUP_NAMES: Record<SearchKind, string> = {
  story: "Stories",
  entity: "People, places and organisations",
  event: "Events",
  claim: "Claims",
};
// Wait for a pause in typing before asking the server.
const DEBOUNCE_MS = 250;
// The server's own bound on a query (packages/api/src/routers/reader.ts).
const MAX_QUERY = 200;

const Results = ({ view }: { view: SearchView }) => {
  const now = useNow();
  const groups = view.groups.filter((g) => g.hits.length > 0);
  if (groups.length === 0) {
    return (
      <EmptyLine>{`Nothing in the ledger matches “${view.query}”.`}</EmptyLine>
    );
  }
  return (
    <View style={{ gap: 28 }}>
      {groups.map((group) => (
        <View key={group.kind} className="gap-1">
          <Txt t="label" color="rd-ink-3" accessibilityRole="header">
            {GROUP_NAMES[group.kind]}
          </Txt>
          <Rows>
            {group.hits.map((hit) => (
              <PressRow
                key={`${hit.ref.type}${hit.ref.id}`}
                label={hit.title}
                onPress={() => router.push(hrefOf(hit.ref))}
              >
                <View className="flex-row items-start gap-2 py-2.5">
                  <View style={{ flex: 1, gap: 2 }}>
                    <Txt t="callout" weight={500}>
                      {hit.title}
                    </Txt>
                    <Txt t="footnote" color="rd-ink-3" numberOfLines={2}>
                      {joinParts([
                        hit.subtitle,
                        hit.when ? formatWhen(hit.when, now) : null,
                      ])}
                    </Txt>
                  </View>
                  {hit.standing && isAlarm(hit.standing) && (
                    <View style={{ paddingTop: 6 }}>
                      <StandingGlyph standing={hit.standing} size={9} />
                    </View>
                  )}
                </View>
              </PressRow>
            ))}
          </Rows>
        </View>
      ))}
    </View>
  );
};

const Search = () => {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const query = useQuery({
    ...orpc.reader.search.queryOptions({ input: { q, full: true } }),
    enabled: q.length > 0,
    placeholderData: keepPreviousData,
  });
  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        style={{ flex: 1, backgroundColor: colors["rd-bg"] }}
        contentContainerStyle={{
          paddingHorizontal: GUTTER,
          paddingTop: insets.top + 12,
          paddingBottom: 48,
          gap: 20,
        }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <Txt t="title-1" accessibilityRole="header">
          Search
        </Txt>
        <TextInput
          value={text}
          onChangeText={setText}
          maxLength={MAX_QUERY}
          placeholder="Stories, people, places, claims"
          placeholderTextColor={colors["rd-ink-3"]}
          accessibilityLabel="Search stories, people, places and claims"
          returnKeyType="search"
          autoCorrect={false}
          clearButtonMode="while-editing"
          style={[
            type.headline,
            {
              color: colors["rd-ink"],
              backgroundColor: colors["rd-tile"],
              borderRadius: radius.panel,
              paddingHorizontal: 16,
              minHeight: 48,
            },
          ]}
        />
        {q.length > 0 && query.isPending && <ActivityIndicator />}
        {query.isError && (
          <EmptyLine>Search could not be reached. Try again.</EmptyLine>
        )}
        {q.length > 0 && query.data && <Results view={query.data} />}
      </ScrollView>
      <StatusShade />
    </View>
  );
};

export default Search;
