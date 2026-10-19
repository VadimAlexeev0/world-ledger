import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { View } from "react-native";

import { BlocMap } from "@/components/coverage";
import { ExternalLink } from "@/components/link-row";
import { Screen } from "@/components/screen";
import { TrustLegend } from "@/components/trust";
import { Body, Kicker, Section, Serif } from "@/components/type";
import { countryName, joinMeta, languageName } from "@/lib/format";
import { blocName, blocOrder, sortBlocs, sourceKindNames } from "@/lib/labels";
import { orpc } from "@/utils/orpc";

const EXAMPLE_BLOCS = ["west", "gulf", "turkey"];

const Paragraph = ({ children }: { children: ReactNode }) => (
  <Body className="pt-3 text-[17px] leading-[26px]">{children}</Body>
);

const Strong = ({ children }: { children: ReactNode }) => (
  <Body className="text-[17px] leading-[26px] font-semibold">{children}</Body>
);

/** Every outlet read, by bloc, with its kind, country and language. */
const Sources = () => {
  const { data } = useQuery(orpc.ledger.sources.queryOptions());
  if (!data) {
    return null;
  }
  return (
    <View className="pt-2">
      {sortBlocs(data.map((s) => s.bloc)).map((bloc) => (
        <View key={bloc} className="gap-1 pt-6">
          <Kicker accessibilityRole="header">{blocName(bloc)}</Kicker>
          {data
            .filter((s) => s.bloc === bloc)
            .map((s) => (
              <ExternalLink
                key={s.id}
                url={s.homepage}
                label={`${s.name}, ${sourceKindNames[s.kind]}`}
              >
                <View className="py-1">
                  <Body className="text-[15px] leading-[22px] font-semibold">
                    {s.name} ↗
                  </Body>
                  <Body className="text-muted text-[13px] leading-5">
                    {joinMeta([
                      sourceKindNames[s.kind],
                      countryName(s.country),
                      s.language === "en" ? null : languageName(s.language),
                    ])}
                  </Body>
                </View>
              </ExternalLink>
            ))}
        </View>
      ))}
    </View>
  );
};

/** What the ledger records, how labels are reached, what is read and what is interpretation. */
const Method = () => (
  <Screen>
    <Kicker>Method</Kicker>
    <Serif
      accessibilityRole="header"
      className="mt-2 text-[30px] leading-9 font-semibold"
    >
      How to read World Ledger
    </Serif>
    <Serif className="text-muted mt-4 text-[19px] leading-7">
      A record of what the world’s outlets report, who says what, and how far
      each claim holds up, so you can weigh it yourself.
    </Serif>

    <Section title="Events, claims and quotes">
      <Paragraph>
        World Ledger reads outlets across the world’s rival blocs, state media
        from every bloc included, and what governments and international bodies
        say in their own words. It records what they report as{" "}
        <Strong>claims</Strong>, each attributed to whoever made it, and gathers
        the claims about one happening into an <Strong>event</Strong>. Nothing
        is stated as fact on World Ledger’s own authority.
      </Paragraph>
      <Paragraph>
        Every claim carries the <Strong>verbatim quotes</Strong> it rests on, in
        the original language with an English translation, checked by code
        against the source text, and a link to the original article. Each quote
        shows who said it and through whom: the speaker, any intermediary, then
        the outlet that carried it.
      </Paragraph>
    </Section>

    <Section
      title="Trust labels"
      note="The marks differ in shape as well as colour."
    >
      <Paragraph>
        Fixed rules derive each claim’s label from its evidence: how many
        independent sources back it and from which blocs, how close they are to
        what happened, and whether a party able to know disputes it. A label is
        never a score, and how often a claim is repeated does not count.
      </Paragraph>
      <View className="pt-3">
        <TrustLegend />
      </View>
    </Section>

    <Section title="Blocs and independent sources">
      <Paragraph>
        Outlets that share an owner or a state count once, and so do a state’s
        ministries and its media: together they are one{" "}
        <Strong>independent source</Strong>. Each outlet belongs to a{" "}
        <Strong>bloc</Strong>, a coarse geopolitical camp. Agreement across
        rival blocs counts for more than agreement within one, because rivals
        have no shared interest in telling the same story.
      </Paragraph>
      <Paragraph>
        The strip of squares on every story shows which blocs have reported it,
        always in the same order. An empty square means no outlet from that bloc
        has reported it yet; who stays silent is information too.
      </Paragraph>
      <View className="border-border bg-surface mt-4 gap-2 rounded-md border p-4">
        <BlocMap blocs={EXAMPLE_BLOCS} />
        <Body className="text-muted text-[13px] leading-5">
          {blocOrder.map(blocName).join(" · ")}. Here: West, Gulf and Turkey
          have reported; the rest have not.
        </Body>
      </View>
    </Section>

    <Section title="Sources read">
      <Paragraph>
        Outlets with their own reporting and full articles, from every bloc,
        state media included. Each is labelled with its kind; none carries a
        credibility score.
      </Paragraph>
      <Sources />
    </Section>

    <Section title="Where accounts differ">
      <Paragraph>
        When claims compete or contradict each other, both are kept and shown
        side by side with who makes each. The ledger never resolves a dispute
        away; the labels say how far each side is supported.
      </Paragraph>
    </Section>

    <Section title="Analysis">
      <Paragraph>
        Some events carry a short <Strong>analysis</Strong>: World Ledger’s
        realist reading of what the event means for the parties’ power and
        security. It treats every party’s statements as evidence from an
        interested actor, Western and official sources included, and weighs a
        statement against interest above a self-serving one. The analysis is
        interpretation, kept apart from the record: it never changes a claim or
        its label.
      </Paragraph>
    </Section>

    <Section title="What appears in the stream">
      <Paragraph>
        The stream shows what changes understanding: new events, new
        developments, competing accounts and label changes. Repeat coverage of
        what an event already holds strengthens its sources quietly instead of
        filling the stream. Top stories rank the last day’s events by impact and
        by how widely they are reported.
      </Paragraph>
      <Paragraph>
        Earlier happenings that reports recall fill in the record without
        entering the stream, and are marked “From later reports”. Happenings
        reported as planned, such as an election date, wait under Coming up
        until news arrives that they have begun.
      </Paragraph>
      <Paragraph>
        When the system is unsure, for example that two events may be the same
        happening or that a high-impact claim rests on one source, the page says
        so under Caveats.
      </Paragraph>
    </Section>
  </Screen>
);

export default Method;
