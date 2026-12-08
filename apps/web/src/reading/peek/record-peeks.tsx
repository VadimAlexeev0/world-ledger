import {
  coverageLine,
  disputedLine,
  factUrl,
  relationOrigin,
  relationSpan,
  formatWhen,
  relationName,
  typeName,
} from "@world-ledger/views/format";
import type { Peek } from "@world-ledger/views/views/peek";

import { Avatar } from "../avatar";
import { useNow } from "../data/now";
import {
  ClaimMeta,
  Eyebrow,
  QuoteLine,
  StandingMark,
  joinParts,
} from "../detail";
import { plainText } from "../plain";
import { ClaimRows, Foot, Head, PeekRows, SHOWN_CLAIMS } from "./parts";

type Of<T extends Peek["type"]> = Extract<Peek, { type: T }>;

export const EntityPeek = ({ peek }: { peek: Of<"entity"> }) => (
  <>
    <Head
      face={
        <Avatar name={peek.entity.name} image={peek.entity.image} size={40} />
      }
      eyebrow={<span className="capitalize">{typeName(peek.entity.type)}</span>}
      title={peek.entity.name}
      sub={
        peek.line ? (
          <span className="first-letter:uppercase">{peek.line}</span>
        ) : undefined
      }
    />
    {peek.relations.length > 0 && (
      <PeekRows>
        {peek.relations.map((r) => (
          <li
            key={r.id}
            className="rd-footnote text-rd-ink-2 flex items-center justify-between gap-3 py-2.5"
          >
            <span className="min-w-0">
              {r.subject.name}{" "}
              <span className="text-rd-ink-3">{relationName(r.type)}</span>{" "}
              {r.object.name}
            </span>
            {r.standing !== "established" && (
              <StandingMark standing={r.standing} spelled />
            )}
          </li>
        ))}
      </PeekRows>
    )}
    <Foot>
      In {peek.stories} {peek.stories === 1 ? "story" : "stories"}
    </Foot>
  </>
);

export const StoryPeek = ({ peek }: { peek: Of<"story"> }) => {
  const { story } = peek;
  return (
    <>
      <Head
        eyebrow={story.topics[0]?.name ?? "Story"}
        title={story.title}
        sub={story.lead ? plainText(story.lead) : undefined}
      />
      {story.latest && (
        <PeekRows>
          <li className="py-3">
            <Eyebrow>Latest</Eyebrow>
            <p className="rd-callout text-rd-ink mt-0.5">
              {story.latest.headline}
            </p>
          </li>
        </PeekRows>
      )}
      <Foot>
        {joinParts([coverageLine(story.strip), disputedLine(story.strip)])}
      </Foot>
    </>
  );
};

export const EventPeek = ({ peek }: { peek: Of<"event"> }) => {
  const now = useNow();
  const { section } = peek;
  const key = section.claims.filter((c) => c.central);
  const shown = (key.length > 0 ? key : section.claims).slice(0, SHOWN_CLAIMS);
  return (
    <>
      <Head
        eyebrow={joinParts([formatWhen(section.when, now), section.place])}
        title={section.headline}
        sub={peek.storyTitle}
      />
      <ClaimRows claims={shown} more={section.claims.length - shown.length} />
      <Foot>{coverageLine(section.strip)}</Foot>
    </>
  );
};

export const ClaimPeek = ({ peek }: { peek: Of<"claim"> }) => {
  const { claim } = peek;
  const [first] = claim.evidence;
  return (
    <>
      <Head
        eyebrow="Claim"
        title={
          <span className="rd-callout font-medium">{claim.proposition}</span>
        }
      />
      <ClaimMeta claim={claim} className="mt-1.5" />
      {first && (
        <PeekRows>
          <li className="py-3">
            <QuoteLine evidence={first} />
          </li>
        </PeekRows>
      )}
      <Foot>
        Reported by {claim.sources.length}{" "}
        {claim.sources.length === 1 ? "outlet" : "outlets"}
      </Foot>
    </>
  );
};

/** Where a tie or its end comes from, linked to the Wikidata fact when there is one. */
const FactLink = ({
  factId,
  children,
}: {
  factId: string | null;
  children: string;
}) =>
  factId ? (
    <a
      href={factUrl(factId)}
      target="_blank"
      rel="noreferrer"
      className="rd-footnote text-rd-ink-2 rd-focus rounded hover:underline"
    >
      {children}
    </a>
  ) : (
    <span className="rd-footnote text-rd-ink-2">{children}</span>
  );

/** The two parties, the type and dates, and the claims that back or dispute it. */
export const RelationPeek = ({ peek }: { peek: Of<"relation"> }) => {
  const { relation } = peek;
  const origin = relationOrigin(relation);
  const shown = peek.backing.slice(0, SHOWN_CLAIMS);
  return (
    <>
      <Head
        face={
          <span className="flex -space-x-2">
            <Avatar
              name={relation.subject.name}
              image={relation.subject.image}
              size={32}
            />
            <Avatar
              name={relation.object.name}
              image={relation.object.image}
              size={32}
            />
          </span>
        }
        eyebrow={joinParts(["Relation", relationSpan(relation)])}
        title={
          <>
            {relation.subject.name}{" "}
            <span className="text-rd-ink-2 font-normal">
              {relationName(relation.type)}
            </span>{" "}
            {relation.object.name}
          </>
        }
        sub={
          relation.proposed
            ? "A new kind of relation, flagged for review"
            : undefined
        }
      />
      <ClaimRows
        claims={shown}
        more={peek.backing.length - shown.length}
        where="back it"
      />
      {peek.disputing.length > 0 && (
        <>
          <Eyebrow className="mt-4">Disputed by</Eyebrow>
          <ClaimRows claims={peek.disputing.slice(0, 2)} more={0} />
        </>
      )}
      <Foot>
        {origin ? (
          <FactLink factId={relation.factId}>{origin}</FactLink>
        ) : (
          <StandingMark standing={relation.standing} spelled />
        )}
        {!origin && relation.factId && (
          <FactLink factId={relation.factId}>End from Wikidata</FactLink>
        )}
      </Foot>
    </>
  );
};
