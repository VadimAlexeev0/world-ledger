import { useQuery } from "@tanstack/react-query";
import {
  coverageLine,
  disputedLine,
  formatWhen,
  relationName,
  typeName,
} from "@world-ledger/views/format";
import type { Ref } from "@world-ledger/views/views/base";
import type { Peek, PeekTarget } from "@world-ledger/views/views/peek";
import { router } from "expo-router";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { Txt } from "@/components/txt";
import { useNow } from "@/lib/now";
import { TOUCH, radius, useColors } from "@/lib/theme";
import { orpc } from "@/utils/orpc";

import { ClaimBlock, Eyebrow, Rows, joinParts } from "./detail";
import { hrefOf, openLabel } from "./links";
import { StandingLabel } from "./marks";
import { Sheet } from "./sheet";

// A tap peeks (design.md §9): what a name, a sentence or a mark rests on, in a sheet, with a way on
// to where the record lives. The peeks mirror the web's (apps/web/src/reading/peek/record-peeks.tsx).

const SHOWN_CLAIMS = 4;

type Open = (target: PeekTarget) => void;

const PeekContext = createContext<Open | null>(null);

export const usePeek = (): Open => {
  const open = useContext(PeekContext);
  if (!open) {
    throw new Error("usePeek must be used inside PeekProvider");
  }
  return open;
};

/** Where the record a peek shows lives, for its Open button. A sentence has no one home. */
const refOf = (peek: Peek): Ref | null => {
  switch (peek.type) {
    case "entity": {
      return { type: "entity", id: peek.entity.id };
    }
    case "story": {
      return { type: "story", id: peek.story.id };
    }
    case "event": {
      return {
        type: "event",
        id: peek.section.id,
        storyId: peek.section.storyId,
      };
    }
    case "claim": {
      return {
        type: "claim",
        id: peek.claim.id,
        storyId: peek.claim.storyId,
        eventId: peek.claim.eventId,
      };
    }
    case "relation": {
      return {
        type: "relation",
        id: peek.relation.id,
        subjectId: peek.relation.subject.id,
      };
    }
    default: {
      return null;
    }
  }
};

const TITLES: Record<PeekTarget["type"], string> = {
  entity: "",
  story: "Story",
  event: "Event",
  claim: "Claim",
  sentence: "What this rests on",
  relation: "Relation",
};

const Head = ({
  eyebrow,
  title,
  sub,
}: {
  eyebrow?: string;
  title: string;
  sub?: string | null;
}) => (
  <View className="gap-1 pb-3">
    {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
    <Txt t="title-3">{title}</Txt>
    {sub ? (
      <Txt t="callout" color="rd-ink-2">
        {sub}
      </Txt>
    ) : null}
  </View>
);

const Foot = ({ children }: { children: string }) =>
  children ? (
    <Txt t="footnote" color="rd-ink-3" style={{ paddingTop: 10 }}>
      {children}
    </Txt>
  ) : null;

const capital = (s: string): string =>
  s ? `${s.charAt(0).toUpperCase()}${s.slice(1)}` : s;

const PeekBody = ({ peek }: { peek: Peek }) => {
  const now = useNow();
  switch (peek.type) {
    case "entity": {
      return (
        <>
          <Head
            eyebrow={capital(typeName(peek.entity.type))}
            title={peek.entity.name}
            sub={peek.line ? capital(peek.line) : null}
          />
          <Rows>
            {peek.relations.map((r) => (
              <View key={r.id} className="gap-1 py-2.5">
                <Txt t="footnote" color="rd-ink-2">
                  {r.subject.name}{" "}
                  <Txt t="footnote" color="rd-ink-3">
                    {relationName(r.type)}
                  </Txt>{" "}
                  {r.object.name}
                </Txt>
                {r.standing !== "established" && (
                  <StandingLabel standing={r.standing} />
                )}
              </View>
            ))}
          </Rows>
          <Foot>{`In ${peek.stories} ${peek.stories === 1 ? "story" : "stories"}`}</Foot>
        </>
      );
    }
    case "story": {
      const { story } = peek;
      return (
        <>
          <Head
            eyebrow={story.topics[0]?.name ?? "Story"}
            title={story.title}
            sub={
              story.lead
                ? story.lead.segments.map((s) => s.text).join("")
                : null
            }
          />
          {story.latest && (
            <View className="gap-0.5 py-2">
              <Eyebrow>Latest</Eyebrow>
              <Txt t="callout">{story.latest.headline}</Txt>
            </View>
          )}
          <Foot>
            {joinParts([coverageLine(story.strip), disputedLine(story.strip)])}
          </Foot>
        </>
      );
    }
    case "event": {
      const { section } = peek;
      const key = section.claims.filter((c) => c.central);
      const shown = (key.length > 0 ? key : section.claims).slice(
        0,
        SHOWN_CLAIMS
      );
      return (
        <>
          <Head
            eyebrow={joinParts([formatWhen(section.when, now), section.place])}
            title={section.headline}
            sub={peek.storyTitle}
          />
          <Rows>
            {shown.map((c) => (
              <ClaimBlock key={c.id} claim={c} quotes={0} />
            ))}
          </Rows>
          <Foot>{coverageLine(section.strip)}</Foot>
        </>
      );
    }
    case "claim": {
      return <ClaimBlock claim={peek.claim} quotes={3} />;
    }
    case "sentence": {
      return (
        <Rows>
          {peek.claims.map((c) => (
            <ClaimBlock key={c.id} claim={c} />
          ))}
        </Rows>
      );
    }
    default: {
      const { relation } = peek;
      return (
        <>
          <Head
            eyebrow={relation.proposed ? "Proposed relation" : "Relation"}
            title={`${relation.subject.name} ${relationName(relation.type)} ${relation.object.name}`}
          />
          <StandingLabel standing={relation.standing} />
          {peek.backing.length > 0 && (
            <View className="pt-3">
              <Eyebrow>Backed by</Eyebrow>
              <Rows>
                {peek.backing.map((c) => (
                  <ClaimBlock key={c.id} claim={c} quotes={0} />
                ))}
              </Rows>
            </View>
          )}
          {peek.disputing.length > 0 && (
            <View className="pt-3">
              <Eyebrow>Disputed by</Eyebrow>
              <Rows>
                {peek.disputing.map((c) => (
                  <ClaimBlock key={c.id} claim={c} quotes={0} />
                ))}
              </Rows>
            </View>
          )}
        </>
      );
    }
  }
};

const OpenButton = ({ to, onDone }: { to: Ref; onDone: () => void }) => {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={openLabel(to)}
      onPress={() => {
        onDone();
        router.push(hrefOf(to));
      }}
      style={{
        minHeight: TOUCH,
        borderRadius: radius.panel,
        backgroundColor: colors["rd-tile"],
        alignItems: "center",
        justifyContent: "center",
      }}
      className="active:opacity-70"
    >
      <Txt t="callout" color="rd-accent" weight={600}>
        {openLabel(to)}
      </Txt>
    </Pressable>
  );
};

const PeekSheet = ({
  target,
  onClose,
}: {
  target: PeekTarget | null;
  onClose: () => void;
}) => {
  const query = useQuery({
    ...orpc.reader.peek.queryOptions({
      input: target ?? { type: "entity", id: "-" },
    }),
    enabled: target !== null,
  });
  const peek = target ? query.data : undefined;
  const to = peek ? refOf(peek) : null;
  // A peek of a story is opened from the story's own card; the button is enough there.
  return (
    <Sheet
      open={target !== null}
      onClose={onClose}
      title={target ? TITLES[target.type] : ""}
      footer={to ? <OpenButton to={to} onDone={onClose} /> : undefined}
    >
      {query.isPending && (
        <View className="items-center py-8">
          <ActivityIndicator />
        </View>
      )}
      {query.isError && (
        <Txt t="callout" color="rd-ink-2" style={{ paddingVertical: 16 }}>
          This could not be loaded. Close the sheet and try again.
        </Txt>
      )}
      {peek && <PeekBody peek={peek} />}
    </Sheet>
  );
};

export const PeekProvider = ({ children }: { children: ReactNode }) => {
  const [target, setTarget] = useState<PeekTarget | null>(null);
  const open = useCallback<Open>((next) => setTarget(next), []);
  const close = useCallback(() => setTarget(null), []);
  const value = useMemo(() => open, [open]);
  return (
    <PeekContext.Provider value={value}>
      {children}
      <PeekSheet target={target} onClose={close} />
    </PeekContext.Provider>
  );
};
