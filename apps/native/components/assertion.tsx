import * as WebBrowser from "expo-web-browser";
import { Pressable, View } from "react-native";

import { Body, Mono, Serif } from "@/components/type";
import { humanize, joinMeta, timeAgo } from "@/lib/format";
import type { Assertion } from "@/lib/types";

const ENGLISH = "en";

/** Speaker first, relaying outlet last, without repeating either end. */
// Speaker first, relaying outlet last; an outlet speaking in its own voice appears once.
const chainOf = (assertion: Assertion): string[] => {
  const hops = [
    assertion.actorLabel,
    ...assertion.relayChain.map((hop) => hop.label),
    assertion.sourceName,
  ];
  return hops.filter(
    (hop, i) =>
      i === 0 || hop.trim().toLowerCase() !== hops[i - 1]?.trim().toLowerCase()
  );
};

export const AssertionItem = ({ assertion }: { assertion: Assertion }) => {
  const translated =
    assertion.spanEnglish &&
    assertion.spanLanguage !== ENGLISH &&
    assertion.spanEnglish !== assertion.span;
  return (
    <View className="gap-2 py-4">
      <Mono className="text-foreground">
        <Mono className="tracking-widest uppercase">{assertion.stance}</Mono>
        {"  "}
        {chainOf(assertion).join(" → ")}
      </Mono>
      <View className="border-separator border-l-2 pl-3">
        <Serif className="text-base leading-6 italic">“{assertion.span}”</Serif>
        {translated ? (
          <Body className="text-muted mt-1 text-sm leading-5">
            {assertion.spanEnglish}
          </Body>
        ) : null}
      </View>
      <View className="flex-row items-center justify-between gap-3">
        <Mono className="flex-1">
          {joinMeta([
            assertion.sourceName,
            humanize(assertion.originGroup),
            assertion.bloc ? humanize(assertion.bloc) : null,
            assertion.spanLanguage?.toUpperCase(),
            timeAgo(assertion.publishedAt ?? assertion.createdAt),
            assertion.provenance === "complete"
              ? null
              : `provenance ${assertion.provenance}`,
          ])}
        </Mono>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`Open source: ${assertion.documentTitle ?? assertion.sourceName}`}
          hitSlop={8}
          onPress={() => WebBrowser.openBrowserAsync(assertion.documentUrl)}
          className="active:opacity-60"
        >
          <Mono className="text-foreground underline">Source ↗</Mono>
        </Pressable>
      </View>
    </View>
  );
};
