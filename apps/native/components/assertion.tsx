import { Text, View } from "react-native";

import { ExternalLink } from "@/components/link-row";
import { Body, Mono, Serif } from "@/components/type";
import { joinMeta, languageName, shortDate } from "@/lib/format";
import { blocName, sourceKindNames, stanceNames } from "@/lib/labels";
import type { Assertion } from "@/lib/types";

const ENGLISH = "en";

const provenanceText: Record<Assertion["provenance"], string | null> = {
  complete: null,
  partial: "Partly verified against the source",
  broken: "Could not be verified against the source",
};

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

/** Distinct speakers in first-seen order. */
export const speakersOf = (assertions: Assertion[]): string[] => [
  ...new Set(assertions.map((a) => a.actorLabel)),
];

/** A verbatim quote with its translation, who said it, who relayed it and where to read it. */
export const AssertionItem = ({
  assertion,
  showStance = false,
}: {
  assertion: Assertion;
  showStance?: boolean;
}) => {
  const translated =
    assertion.spanEnglish &&
    assertion.spanLanguage !== ENGLISH &&
    assertion.spanEnglish !== assertion.span;
  const language =
    assertion.spanLanguage && assertion.spanLanguage !== ENGLISH
      ? `In ${languageName(assertion.spanLanguage)}`
      : null;
  return (
    <View className="gap-2 py-3">
      <View className="border-separator border-l-2 pl-3">
        <Serif className="text-base leading-6 italic" selectable>
          “{assertion.span}”
        </Serif>
        {translated ? (
          <Body className="text-muted mt-1.5 text-sm leading-5" selectable>
            <Text className="font-semibold">Translation </Text>
            {assertion.spanEnglish}
          </Body>
        ) : null}
      </View>
      <Body className="text-[13px] leading-5">
        {showStance ? (
          <Text className="text-muted font-semibold">
            {stanceNames[assertion.stance]}:{" "}
          </Text>
        ) : null}
        {chainOf(assertion).join(" → ")}
      </Body>
      <View className="flex-row items-center justify-between gap-3">
        <Mono className="flex-1 leading-4">
          {joinMeta([
            sourceKindNames[assertion.sourceKind],
            blocName(assertion.bloc),
            language,
            shortDate(assertion.publishedAt ?? assertion.createdAt),
            provenanceText[assertion.provenance],
          ])}
        </Mono>
        <ExternalLink
          url={assertion.documentUrl}
          label={`Read the original: ${assertion.documentTitle ?? assertion.sourceName}`}
        >
          <Body className="py-1 text-[13px] underline">Original ↗</Body>
        </ExternalLink>
      </View>
    </View>
  );
};
