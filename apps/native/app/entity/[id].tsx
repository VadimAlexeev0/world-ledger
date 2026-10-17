import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Pressable, View } from "react-native";

import { EventCard } from "@/components/event-card";
import { InStream } from "@/components/in-stream";
import { LinkRow } from "@/components/link-row";
import { Markers } from "@/components/markers";
import { Empty, Failed, Loading, Screen } from "@/components/screen";
import { TrustBadge } from "@/components/trust";
import { Body, Mono, Rule, Section, Serif } from "@/components/type";
import { humanize, joinMeta, timeAgo } from "@/lib/format";
import { orpc } from "@/utils/orpc";

const roleOrder = [
  "actor",
  "target",
  "location",
  "affected",
  "mentioned",
] as const;

const EntityScreen = () => {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useQuery(orpc.ledger.entity.queryOptions({ input: { id } }));

  if (query.isPending) {
    return <Loading />;
  }
  if (query.isError) {
    return <Failed error={query.error} retry={query.refetch} />;
  }

  const { entity, aliases, events, statements, theses, markers } = query.data;
  const otherAliases = aliases.filter((alias) => alias !== entity.name);

  return (
    <Screen refetch={query.refetch}>
      <Serif accessibilityRole="header" className="text-3xl">
        {entity.name}
      </Serif>
      <View className="mt-2 flex-row flex-wrap items-center gap-3">
        <Mono>{joinMeta([humanize(entity.type), entity.country])}</Mono>
        {entity.qid ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`Wikidata ${entity.qid}`}
            hitSlop={8}
            onPress={() =>
              WebBrowser.openBrowserAsync(
                `https://www.wikidata.org/wiki/${entity.qid}`
              )
            }
            className="active:opacity-60"
          >
            <Mono className="text-foreground underline">{entity.qid} ↗</Mono>
          </Pressable>
        ) : null}
        <InStream scope={entity.name} entityId={entity.id} />
      </View>
      {entity.description ? (
        <Body className="mt-4">{entity.description}</Body>
      ) : null}
      {otherAliases.length > 0 ? (
        <Mono className="mt-4 leading-5">{otherAliases.join(" · ")}</Mono>
      ) : null}

      <Markers markers={markers} />

      {roleOrder.map((role) => {
        const group = events.filter((e) => e.role === role);
        if (group.length === 0) {
          return null;
        }
        return (
          <Section key={role} title={`${role} · ${group.length}`}>
            {group.map((event) => (
              <View key={event.id}>
                <View className="py-4">
                  <EventCard event={event} />
                </View>
                <Rule />
              </View>
            ))}
          </Section>
        );
      })}
      {events.length === 0 ? <Empty>No events yet</Empty> : null}

      {statements.length > 0 ? (
        <Section title="Statements">
          {statements.map((statement) => (
            <View key={`${statement.claimId}:${statement.at.getTime()}`}>
              <LinkRow
                href={`/claim/${statement.claimId}`}
                label={`Claim: ${statement.proposition}`}
              >
                <View className="gap-2 py-4">
                  <Mono className="tracking-wider uppercase">
                    {joinMeta([
                      statement.stance,
                      statement.sourceName,
                      timeAgo(statement.at),
                    ])}
                  </Mono>
                  <Serif className="text-base leading-6 italic">
                    “{statement.spanEnglish ?? statement.span}”
                  </Serif>
                  <Body className="text-muted text-sm leading-5">
                    {statement.proposition}
                  </Body>
                  <TrustBadge label={statement.trustLabel} />
                </View>
              </LinkRow>
              <Rule />
            </View>
          ))}
        </Section>
      ) : null}

      {theses.length > 0 ? (
        <Section title="Theses">
          {theses.map((thesis) => (
            <View key={thesis.id}>
              <LinkRow
                href={`/thesis/${thesis.id}`}
                label={`Thesis: ${thesis.proposition}`}
              >
                <View className="gap-2 py-4">
                  <Serif className="text-base leading-6">
                    {thesis.proposition}
                  </Serif>
                  <TrustBadge label={thesis.trustLabel} />
                </View>
              </LinkRow>
              <Rule />
            </View>
          ))}
        </Section>
      ) : null}
    </Screen>
  );
};

export default EntityScreen;
