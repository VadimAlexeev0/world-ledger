import { useQuery } from "@tanstack/react-query";
import { plural } from "@world-ledger/views/format";
import {
  JUDGED,
  METHOD_BLOCS,
  METHOD_INTRO,
  METHOD_PARTY_NOTE,
  METHOD_TRACK_RECORDS,
  RULES,
} from "@world-ledger/views/method-copy";
import { standingMeanings, standingNames } from "@world-ledger/views/standing";
import type { MethodView } from "@world-ledger/views/views/method";
import { blocName } from "@world-ledger/views/vocabulary";
import { Pressable, View } from "react-native";

import { Txt } from "@/components/txt";
import { radius, useColors } from "@/lib/theme";
import { Rows } from "@/reading/detail";
import { StandingGlyph } from "@/reading/marks";
import { Part, Scroll, ViewState } from "@/reading/page";
import { usePeek } from "@/reading/peek";
import { orpc } from "@/utils/orpc";

// How verification works (design.md §6, Method), as on the web (apps/web/src/reading/pages/
// method.tsx); the words come from packages/views so both say the same.

const Note = ({ children }: { children: string }) => (
  <Txt t="footnote" color="rd-ink-3" style={{ marginTop: -6 }}>
    {children}
  </Txt>
);

const Standings = ({ view }: { view: MethodView }) => {
  const peek = usePeek();
  const colors = useColors();
  return (
    <Rows>
      {view.standings.map((s) => (
        <View key={s.standing} className="gap-1.5 py-4">
          <View className="flex-row items-center gap-1.5">
            <StandingGlyph standing={s.standing} size={10} />
            <Txt t="label">{standingNames[s.standing]}</Txt>
          </View>
          <Txt t="callout">{standingMeanings[s.standing]}</Txt>
          <Txt t="footnote" color="rd-ink-3">
            {`${plural(s.claims, "claim", "claims")} in the ledger`}
          </Txt>
          {s.example && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={s.example.proposition}
              onPress={() =>
                peek({ type: "claim", id: s.example?.claimId ?? "" })
              }
              style={{
                marginTop: 6,
                padding: 14,
                borderRadius: radius.panel,
                backgroundColor: colors["rd-tile"],
              }}
              className="active:opacity-70"
            >
              <Txt t="callout">{s.example.proposition}</Txt>
            </Pressable>
          )}
        </View>
      ))}
    </Rows>
  );
};

const Method = () => {
  const query = useQuery(orpc.reader.method.queryOptions());
  return (
    <ViewState query={query} what="method">
      {(view) => (
        <Scroll refetch={query.refetch}>
          <Txt t="display" accessibilityRole="header">
            How verification works
          </Txt>
          <Txt t="lede" color="rd-ink-2" style={{ marginTop: 16 }}>
            {METHOD_INTRO}
          </Txt>
          <Part title="The standings">
            <Note>A recent claim of each</Note>
            <Standings view={view} />
          </Part>
          <Part title="What the editor judges">
            <Note>The same questions of every claim</Note>
            <Rows>
              {JUDGED.map((j) => (
                <View key={j.name} className="gap-1 py-3">
                  <Txt t="label">{j.name}</Txt>
                  <Txt t="callout">{j.says}</Txt>
                </View>
              ))}
            </Rows>
          </Part>
          <Part title="From answers to a standing">
            <Note>{`Fixed rules, applied in order (${view.rulesVersion})`}</Note>
            {RULES.map((r, i) => (
              <View key={r} className="flex-row gap-2">
                <Txt t="body" color="rd-ink-3">{`${i + 1}.`}</Txt>
                <Txt t="body" style={{ flex: 1 }}>
                  {r}
                </Txt>
              </View>
            ))}
            <Txt t="body" color="rd-ink-2">
              {METHOD_PARTY_NOTE}
            </Txt>
          </Part>
          <Part title="Blocs">
            <Note>Where the sources sit</Note>
            <Txt t="body" color="rd-ink-2">
              {METHOD_BLOCS}
            </Txt>
            <View className="flex-row flex-wrap gap-x-5 gap-y-1.5">
              {view.blocs.map((b) => (
                <Txt key={b.bloc} t="callout">
                  {`${blocName(b.bloc)} `}
                  <Txt t="callout" color="rd-ink-3">
                    {plural(b.sources, "source", "sources")}
                  </Txt>
                </Txt>
              ))}
            </View>
          </Part>
          <Part title="Track records">
            <Txt t="body" color="rd-ink-2">
              {METHOD_TRACK_RECORDS}
            </Txt>
          </Part>
        </Scroll>
      )}
    </ViewState>
  );
};

export default Method;
