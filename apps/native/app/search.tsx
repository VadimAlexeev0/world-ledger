import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Input, Spinner, TextField } from "heroui-native";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { EventCard } from "@/components/event-card";
import { LinkRow } from "@/components/link-row";
import { Empty, Screen } from "@/components/screen";
import { TrustBadge } from "@/components/trust";
import { Body, Mono, Rule, Section, Serif } from "@/components/type";
import { entityTypeNames } from "@/lib/labels";
import { orpc } from "@/utils/orpc";

const MIN_QUERY = 2;
const MAX_QUERY = 100;
const DEBOUNCE_MS = 250;

const useDebounced = (value: string): string => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return debounced;
};

const Search = () => {
  const [text, setText] = useState("");
  const q = useDebounced(text.trim()).slice(0, MAX_QUERY);
  const query = useQuery(
    orpc.ledger.search.queryOptions({
      input: { q },
      enabled: q.length >= MIN_QUERY,
      placeholderData: keepPreviousData,
    })
  );
  const active = q.length >= MIN_QUERY;
  const data = active ? query.data : undefined;
  const nothing =
    data &&
    data.entities.length + data.events.length + data.theses.length === 0;

  return (
    <Screen>
      <TextField>
        <Input
          accessibilityLabel="Search the ledger"
          value={text}
          onChangeText={setText}
          placeholder="People, places, events, theses"
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          maxLength={MAX_QUERY}
        />
      </TextField>

      {active && query.isPending ? (
        <View className="py-6">
          <Spinner color="default" />
        </View>
      ) : null}
      {active && query.isError ? <Empty>Search failed</Empty> : null}
      {nothing ? <Empty>No matches</Empty> : null}

      {data && data.entities.length > 0 ? (
        <Section title="People, groups and places">
          {data.entities.map((entity) => (
            <View key={entity.id}>
              <LinkRow
                href={`/entity/${entity.id}`}
                label={`Entity: ${entity.name}`}
              >
                <View className="gap-1 py-3">
                  <View className="flex-row items-baseline justify-between gap-3">
                    <Serif className="flex-1 text-lg">{entity.name}</Serif>
                    <Mono>{entityTypeNames[entity.type]}</Mono>
                  </View>
                  {entity.description ? (
                    <Body className="text-muted text-sm leading-5">
                      {entity.description}
                    </Body>
                  ) : null}
                </View>
              </LinkRow>
              <Rule />
            </View>
          ))}
        </Section>
      ) : null}

      {data && data.events.length > 0 ? (
        <Section title="Events">
          {data.events.map((event) => (
            <View key={event.id}>
              <View className="py-4">
                <EventCard event={event} size="compact" />
              </View>
              <Rule />
            </View>
          ))}
        </Section>
      ) : null}

      {data && data.theses.length > 0 ? (
        <Section title="Theses">
          {data.theses.map((thesis) => (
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

export default Search;
