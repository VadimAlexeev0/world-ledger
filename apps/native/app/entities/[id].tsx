import { useQuery } from "@tanstack/react-query";
import {
  formatPartialDate,
  formatWhen,
  relationName,
  typeName,
} from "@world-ledger/views/format";
import type { RelationView } from "@world-ledger/views/views/base";
import type { EntityView } from "@world-ledger/views/views/entity";
import { router, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Image, View } from "react-native";

import { Txt } from "@/components/txt";
import { useNow } from "@/lib/now";
import { useColors } from "@/lib/theme";
import { Glance } from "@/reading/blocks";
import { PressRow, QuietButton, Rows } from "@/reading/detail";
import { entityHref } from "@/reading/links";
import { StandingGlyph } from "@/reading/marks";
import { EmptyLine, Part, Scroll, ViewState } from "@/reading/page";
import { usePeek } from "@/reading/peek";
import { Prose } from "@/reading/prose";
import { orpc } from "@/utils/orpc";

// A person, organisation or place (product.md §3.4), as on the web (apps/web/src/reading/pages/
// entity.tsx): header, glance grid, profile, relations, and the events it appears in.

const APPEARANCES = 12;
const AVATAR = 32;

const capital = (s: string): string =>
  s ? `${s.charAt(0).toUpperCase()}${s.slice(1)}` : s;

const Avatar = ({ name, image }: { name: string; image: string | null }) => {
  const colors = useColors();
  return image ? (
    <Image
      source={{ uri: image }}
      accessibilityIgnoresInvertColors
      style={{
        width: AVATAR,
        height: AVATAR,
        borderRadius: AVATAR / 2,
        backgroundColor: colors["rd-inset"],
      }}
    />
  ) : (
    <View
      style={{
        width: AVATAR,
        height: AVATAR,
        borderRadius: AVATAR / 2,
        backgroundColor: colors["rd-inset"],
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Txt t="label" color="rd-ink-2">
        {name.charAt(0)}
      </Txt>
    </View>
  );
};

// A relation as a sentence, the other party a link; the type peeks the claims behind it.
const RelationLine = ({
  relation,
  self,
}: {
  relation: RelationView;
  self: string;
}) => {
  const peek = usePeek();
  const other =
    relation.subject.id === self ? relation.object : relation.subject;
  const name = (id: string, label: string) =>
    id === self ? (
      label
    ) : (
      <Txt
        t="callout"
        color="rd-accent"
        accessibilityRole="link"
        onPress={() => router.push(entityHref(id))}
      >
        {label}
      </Txt>
    );
  return (
    <View className="flex-row items-center gap-3 py-3">
      <Avatar name={other.name} image={other.image} />
      <View style={{ flex: 1 }}>
        <Txt t="callout">
          {name(relation.subject.id, relation.subject.name)}{" "}
          <Txt
            t="callout"
            color="rd-ink-2"
            accessibilityRole="button"
            onPress={() => peek({ type: "relation", id: relation.id })}
          >
            {relationName(relation.type)}
          </Txt>{" "}
          {name(relation.object.id, relation.object.name)}
        </Txt>
        {relation.validFrom && (
          <Txt t="footnote" color="rd-ink-3">
            {`since ${formatPartialDate(relation.validFrom)}`}
          </Txt>
        )}
      </View>
      {relation.standing !== "established" && (
        <StandingGlyph standing={relation.standing} size={9} />
      )}
    </View>
  );
};

const Header = ({ entity }: { entity: EntityView }) => {
  const line = entity.wikidataDescription ?? entity.description;
  return (
    <View className="gap-2 pb-8">
      <Txt t="display" accessibilityRole="header">
        {entity.name}
      </Txt>
      {line && (
        <Txt t="lede" color="rd-ink-2">
          {capital(line)}
        </Txt>
      )}
      <View className="flex-row flex-wrap items-center gap-x-2 pt-2">
        <Txt t="footnote" color="rd-ink-3">
          {capital(typeName(entity.type))}
        </Txt>
        {entity.qid && (
          <QuietButton
            label="Wikidata ↗"
            kind="link"
            onPress={() =>
              WebBrowser.openBrowserAsync(
                `https://www.wikidata.org/wiki/${entity.qid}`
              )
            }
          />
        )}
        {entity.relations.length > 0 && (
          <QuietButton
            label="Open in graph"
            kind="link"
            onPress={() =>
              router.push({ pathname: "/graph", params: { center: entity.id } })
            }
          />
        )}
      </View>
    </View>
  );
};

const Body = ({
  entity,
  refetch,
}: {
  entity: EntityView;
  refetch: () => Promise<unknown>;
}) => {
  const peek = usePeek();
  const now = useNow();
  return (
    <Scroll refetch={refetch}>
      <Header entity={entity} />
      <Glance tiles={entity.glance} blocks={entity.blocks} />
      {entity.profile.length > 0 && (
        <Part title="Profile">
          <Prose sentences={entity.profile} />
        </Part>
      )}
      {entity.relations.length > 0 && (
        <Part title="Relations">
          <Rows>
            {entity.relations.map((r) => (
              <RelationLine key={r.id} relation={r} self={entity.id} />
            ))}
          </Rows>
        </Part>
      )}
      <Part title="Appearances">
        <Txt t="footnote" color="rd-ink-3" style={{ marginTop: -6 }}>
          Newest first
        </Txt>
        {entity.timeline.length > 0 ? (
          entity.timeline.slice(0, APPEARANCES).map((entry) => (
            <PressRow
              key={entry.eventId}
              label={entry.headline}
              onPress={() => peek({ type: "event", id: entry.eventId })}
            >
              <View className="gap-0.5 py-1">
                <Txt t="footnote" color="rd-ink-3">
                  {`${formatWhen(entry.when, now)} · ${entry.storyTitle}`}
                </Txt>
                <Txt t="headline">{entry.headline}</Txt>
              </View>
            </PressRow>
          ))
        ) : (
          <EmptyLine>Not yet named in any reported event.</EmptyLine>
        )}
      </Part>
    </Scroll>
  );
};

const EntityScreen = () => {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useQuery(orpc.reader.entity.queryOptions({ input: { id } }));
  return (
    <ViewState query={query} what="page">
      {(entity) => <Body entity={entity} refetch={query.refetch} />}
    </ViewState>
  );
};

export default EntityScreen;
