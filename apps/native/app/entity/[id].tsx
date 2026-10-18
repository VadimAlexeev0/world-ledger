import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { Capped } from "@/components/disclosure";
import { EventCard } from "@/components/event-card";
import { InStream } from "@/components/in-stream";
import { ExternalLink, LinkRow } from "@/components/link-row";
import { Markers } from "@/components/markers";
import { Empty, Failed, Loading, Screen } from "@/components/screen";
import { TrustBadge } from "@/components/trust";
import { Body, Kicker, Mono, Rule, Section, Serif } from "@/components/type";
import { countryName, joinMeta, timeAgo } from "@/lib/format";
import {
  entityTypeNames,
  roleNames,
  roleOrder,
  stanceNames,
} from "@/lib/labels";
import { orpc } from "@/utils/orpc";

const SHOWN = 5;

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
      <Kicker>
        {joinMeta([entityTypeNames[entity.type], countryName(entity.country)])}
      </Kicker>
      <Serif
        accessibilityRole="header"
        className="mt-2 text-[30px] leading-9 font-semibold"
      >
        {entity.name}
      </Serif>
      {entity.description ? (
        <Body className="mt-3 text-[17px] leading-7">{entity.description}</Body>
      ) : null}
      {otherAliases.length > 0 ? (
        <Body className="text-muted mt-3 text-sm leading-5">
          Also known as {otherAliases.join(" · ")}
        </Body>
      ) : null}
      <View className="mt-3 flex-row flex-wrap items-center gap-4">
        <InStream scope={entity.name} entityId={entity.id} />
        {entity.qid ? (
          <ExternalLink
            url={`https://www.wikidata.org/wiki/${entity.qid}`}
            label={`${entity.name} on Wikidata`}
          >
            <Body className="py-1 text-[13px] leading-5 underline">
              Wikidata ↗
            </Body>
          </ExternalLink>
        ) : null}
      </View>

      {roleOrder.map((role) => {
        const group = events.filter((e) => e.role === role);
        if (group.length === 0) {
          return null;
        }
        return (
          <Section key={role} title={`${roleNames[role]} · ${group.length}`}>
            <Capped items={group} shown={SHOWN} noun="events">
              {(event, index) => (
                <View key={event.id}>
                  {index > 0 ? <Rule /> : null}
                  <View className="py-4">
                    <EventCard event={event} size="compact" />
                  </View>
                </View>
              )}
            </Capped>
          </Section>
        );
      })}
      {events.length === 0 ? <Empty>No events yet</Empty> : null}

      {statements.length > 0 ? (
        <Section
          title="In their own words"
          note="Statements attributed to them, verbatim."
        >
          <Capped items={statements} shown={SHOWN} noun="statements">
            {(statement) => (
              <View key={`${statement.claimId}:${statement.at.getTime()}`}>
                <LinkRow
                  href={`/claim/${statement.claimId}`}
                  label={`Claim: ${statement.proposition}`}
                >
                  <View className="gap-2 py-4">
                    <Mono>
                      {joinMeta([
                        stanceNames[statement.stance],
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
              </View>
            )}
          </Capped>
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

      <Markers markers={markers} />
    </Screen>
  );
};

export default EntityScreen;
