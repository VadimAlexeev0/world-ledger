import { standingNames } from "@world-ledger/reader/standing";
import type { ClaimView } from "@world-ledger/reader/views";
import { CheckIcon, PencilLineIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Avatar } from "./avatar";
import { reader } from "./data";
import {
  ClaimMeta,
  Eyebrow,
  QuoteLine,
  StandingMark,
  joinParts,
} from "./detail";
import { formatWhen, relationName } from "./format";
import { StandingGlyph, coverageLine, disputedLine } from "./marks";
import type { PeekTarget } from "./peek";
import { plainText } from "./plain";

const SHOWN_CLAIMS = 3;

// Every peek has the same parts: an eyebrow, a title, rows divided by hairlines, a footer.

const Head = ({
  eyebrow,
  title,
  sub,
  face,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  face?: ReactNode;
}) => (
  <header className="flex items-start gap-3">
    {face}
    <div className="min-w-0 flex-1">
      {eyebrow && <Eyebrow className="mb-1">{eyebrow}</Eyebrow>}
      <div className="rd-headline text-rd-ink">{title}</div>
      {sub && (
        <p className="rd-footnote text-rd-ink-2 mt-1 line-clamp-2">{sub}</p>
      )}
    </div>
  </header>
);

const PeekRows = ({ children }: { children: ReactNode }) => (
  <ul className="divide-rd-hair border-rd-hair mt-4 divide-y border-y">
    {children}
  </ul>
);

const Foot = ({ children }: { children: ReactNode }) => (
  <footer className="rd-footnote text-rd-ink-3 flex items-center gap-1.5 pt-3">
    {children}
  </footer>
);

const ClaimRows = ({ claims, more }: { claims: ClaimView[]; more: number }) => (
  <PeekRows>
    {claims.map((c) => (
      <li key={c.id} className="py-3">
        <p className="rd-callout text-rd-ink line-clamp-3">{c.proposition}</p>
        <ClaimMeta claim={c} className="mt-1" />
      </li>
    ))}
    {more > 0 && (
      <li className="rd-footnote text-rd-ink-3 py-3">
        {more} more {more === 1 ? "claim" : "claims"} in the story
      </li>
    )}
  </PeekRows>
);

const SentencePeek = ({
  target,
}: {
  target: Extract<PeekTarget, { type: "sentence" }>;
}) => {
  const claims = target.claimIds.flatMap((id) => {
    const c = reader.claim(id);
    return c ? [c] : [];
  });
  const outlets = new Set(claims.flatMap((c) => c.sources.map((s) => s.id)))
    .size;
  const { check } = target;
  return (
    <>
      <Head
        eyebrow="Behind this sentence"
        title={
          <span className="inline-flex items-center gap-2">
            <StandingGlyph
              standing={target.standing}
              size={10}
              labelled={false}
            />
            {standingNames[target.standing]}
          </span>
        }
        sub={`${claims.length} ${claims.length === 1 ? "claim" : "claims"} from ${outlets} ${outlets === 1 ? "outlet" : "outlets"}`}
      />
      <ClaimRows
        claims={claims.slice(0, SHOWN_CLAIMS)}
        more={claims.length - SHOWN_CLAIMS}
      />
      {check.status === "revised" ? (
        <Foot>
          <div>
            <div className="text-rd-ink-2 flex items-center gap-1.5 font-medium">
              <PencilLineIcon className="size-3.5" aria-hidden="true" />
              Revised on review
            </div>
            <p className="text-rd-ink-2 mt-1">{check.reason}</p>
            <p className="mt-1 line-through decoration-1">{check.before}</p>
          </div>
        </Foot>
      ) : (
        <Foot>
          <CheckIcon className="size-3.5" aria-hidden="true" />
          Checked against its sources before publishing
        </Foot>
      )}
    </>
  );
};

export const PeekContent = ({ target }: { target: PeekTarget }) => {
  if (target.type === "sentence") {
    return <SentencePeek target={target} />;
  }
  const peek = reader.peek(target);
  if (!peek) {
    return <p className="rd-callout text-rd-ink-3">Not in the ledger.</p>;
  }
  switch (peek.type) {
    case "entity": {
      return (
        <>
          <Head
            face={
              <Avatar
                name={peek.entity.name}
                image={peek.entity.image}
                size={40}
              />
            }
            eyebrow={
              <span className="capitalize">
                {peek.entity.type.replaceAll("_", " ")}
              </span>
            }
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
                    <span className="text-rd-ink-3">
                      {relationName(r.type)}
                    </span>{" "}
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
    }
    case "story": {
      const { card } = peek;
      const disputed = disputedLine(card.strip);
      return (
        <>
          <Head
            eyebrow={card.topics[0]?.name ?? "Story"}
            title={card.title}
            sub={plainText(card.lead)}
          />
          <PeekRows>
            <li className="py-3">
              <Eyebrow>Latest</Eyebrow>
              <p className="rd-callout text-rd-ink mt-0.5">
                {card.latest.headline}
              </p>
            </li>
          </PeekRows>
          <Foot>{joinParts([coverageLine(card.strip), disputed])}</Foot>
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
            eyebrow={`${formatWhen(section.when, reader.now)}${section.place ? ` · ${section.place}` : ""}`}
            title={section.headline}
            sub={peek.storyTitle}
          />
          <ClaimRows
            claims={shown}
            more={section.claims.length - shown.length}
          />
          <Foot>{coverageLine(section.strip)}</Foot>
        </>
      );
    }
    case "claim": {
      const { claim } = peek;
      return (
        <>
          <Head
            eyebrow="Claim"
            title={
              <span className="rd-callout font-medium">
                {claim.proposition}
              </span>
            }
          />
          <ClaimMeta claim={claim} className="mt-1.5" />
          {claim.evidence[0] && (
            <PeekRows>
              <li className="py-3">
                <QuoteLine evidence={claim.evidence[0]} />
              </li>
            </PeekRows>
          )}
          <Foot>
            Reported by {claim.sources.length}{" "}
            {claim.sources.length === 1 ? "outlet" : "outlets"}
          </Foot>
        </>
      );
    }
    default: {
      return null;
    }
  }
};
