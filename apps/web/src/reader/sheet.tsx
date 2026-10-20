import type { BlockView } from "@world-ledger/reader/views";
import { blocName } from "@world-ledger/reader/vocabulary";
import { XIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

import { Avatar } from "./avatar";
import { reader } from "./data";
import {
  ClaimMeta,
  Eyebrow,
  MetaLine,
  QuoteLine,
  Row,
  Rows,
  StandingKey,
  StandingMark,
} from "./detail";
import { formatWhen, relationName } from "./format";
import { RefLink } from "./peek";
import { PlacesMap } from "./tiles/map";
import { Network } from "./tiles/network";
import { SeriesChart, SeriesLegend } from "./tiles/series";
import { dateLeaf, figureText } from "./tiles/text-tiles";

const NAME_LINK = "rd-focus rounded hover:underline";

const Lead = ({ children, sub }: { children: ReactNode; sub?: ReactNode }) => (
  <>
    <div className="rd-headline text-rd-ink">{children}</div>
    {sub && <div className="rd-footnote text-rd-ink-3 mt-0.5">{sub}</div>}
  </>
);

const BigLead = ({ big, small }: { big: string; small: string }) => (
  <>
    <div className="rd-figure text-rd-ink text-[2rem]">{big}</div>
    <div className="rd-footnote text-rd-ink-3 mt-1">{small}</div>
  </>
);

interface Detail {
  title: string;
  note?: string;
  body: ReactNode;
}

/** What a block says in full: its title, a line of context, and the rows. */
const detailOf = (block: BlockView): Detail | null => {
  switch (block.kind) {
    case "key_figures": {
      return {
        title: block.caption,
        body: (
          <Rows>
            {block.items.map((item) => (
              <Row
                key={item.claim.id}
                wide="11rem"
                lead={
                  <BigLead big={figureText(item.claim)} small={item.label} />
                }
              >
                <p className="rd-body text-rd-ink">{item.claim.proposition}</p>
                <ClaimMeta claim={item.claim} className="mt-1.5" />
                <div className="mt-4 space-y-3">
                  {item.claim.evidence.slice(0, 2).map((e) => (
                    <QuoteLine key={e.assertionId} evidence={e} />
                  ))}
                </div>
              </Row>
            ))}
          </Rows>
        ),
      };
    }
    case "figures_over_time": {
      return {
        title: block.caption,
        note: block.measure,
        body: (
          <>
            <SeriesLegend content={block} />
            <div className="bg-rd-tile mt-3 flex h-72 flex-col rounded-2xl p-5">
              <SeriesChart content={block} detailed />
            </div>
            <Rows className="mt-8">
              {block.series.flatMap((s) =>
                s.points.map((p) => (
                  <Row
                    key={p.claimId}
                    lead={
                      <Lead sub={s.name}>
                        {formatWhen({ at: p.at, precision: "day" }, reader.now)}
                      </Lead>
                    }
                  >
                    <div className="flex items-baseline justify-between gap-6">
                      <span className="rd-figure text-rd-ink text-[1.375rem]">
                        {p.value.toLocaleString("en-GB")}
                      </span>
                      <span className="rd-footnote">
                        <StandingMark standing={p.standing} spelled />
                      </span>
                    </div>
                  </Row>
                ))
              )}
            </Rows>
          </>
        ),
      };
    }
    case "timeline": {
      return {
        title: block.caption,
        note: `${block.entries.length} events, oldest first`,
        body: (
          <Rows>
            {block.entries.map((entry) => (
              <Row
                key={entry.eventId}
                lead={
                  <Lead sub={entry.background ? "Earlier" : undefined}>
                    {formatWhen(entry.when, reader.now)}
                  </Lead>
                }
              >
                <RefLink
                  target={{ type: "event", id: entry.eventId }}
                  plain
                  className={`rd-headline text-rd-ink ${NAME_LINK}`}
                >
                  {entry.headline}
                </RefLink>
                <MetaLine
                  standing={entry.standing}
                  parts={[
                    entry.place,
                    `${entry.sources} ${entry.sources === 1 ? "outlet" : "outlets"}`,
                  ]}
                  className="mt-1"
                />
              </Row>
            ))}
          </Rows>
        ),
      };
    }
    case "whats_next": {
      return {
        title: block.caption,
        body: (
          <Rows>
            {block.items.map((item) => {
              const [big, small] = dateLeaf(item.at, item.precision);
              return (
                <Row
                  key={`${item.at}${item.label}`}
                  lead={<BigLead big={big} small={small} />}
                >
                  <p className="rd-body text-rd-ink">{item.label}</p>
                  <MetaLine
                    standing={item.standing}
                    parts={[]}
                    className="mt-1"
                  />
                </Row>
              );
            })}
          </Rows>
        ),
      };
    }
    case "rival_accounts": {
      return {
        title: block.caption,
        body: (
          <div className="space-y-12">
            {block.disputes.map((dispute) => (
              <section key={dispute.question}>
                <h3 className="rd-title-3 mb-4">{dispute.question}</h3>
                <Rows>
                  {dispute.accounts.map((a) => (
                    <Row key={a.claim.id} lead={<Lead>{a.party}</Lead>}>
                      <p className="rd-body text-rd-ink">
                        {a.claim.proposition}
                      </p>
                      <ClaimMeta claim={a.claim} className="mt-1.5" />
                      {a.claim.evidence[0] && (
                        <QuoteLine
                          evidence={a.claim.evidence[0]}
                          className="mt-4"
                        />
                      )}
                    </Row>
                  ))}
                </Rows>
              </section>
            ))}
          </div>
        ),
      };
    }
    case "quotes": {
      return {
        title: block.caption,
        body: (
          <Rows>
            {block.quotes.map((q) => {
              const chip = q.party.entityId
                ? reader.chip(q.party.entityId)
                : null;
              return (
                <Row
                  key={q.assertionId}
                  wide="11rem"
                  lead={
                    <div className="flex items-start gap-3">
                      <Avatar
                        name={q.party.label}
                        image={chip?.image ?? null}
                        size={32}
                      />
                      <div className="rd-label text-rd-ink pt-1.5">
                        {q.party.label}
                      </div>
                    </div>
                  }
                >
                  <QuoteLine evidence={q} showSpeaker={false} />
                </Row>
              );
            })}
          </Rows>
        ),
      };
    }
    case "map": {
      return {
        title: block.caption,
        body: (
          <>
            <div className="rd-tile relative h-[26rem]">
              <PlacesMap places={block.places} maxLabels={20} />
            </div>
            <Rows className="mt-8">
              {block.places.map((p) => (
                <Row key={p.entityId} lead={<Lead>{p.label}</Lead>}>
                  <div className="flex items-baseline justify-between gap-4">
                    <MetaLine
                      standing={p.standing}
                      parts={[
                        `${p.eventIds.length} ${p.eventIds.length === 1 ? "event" : "events"}`,
                      ]}
                    />
                    <RefLink
                      target={{ type: "entity", id: p.entityId }}
                      plain
                      className={`rd-footnote text-rd-ink-3 ${NAME_LINK}`}
                    >
                      About {p.label}
                    </RefLink>
                  </div>
                </Row>
              ))}
            </Rows>
          </>
        ),
      };
    }
    case "actors": {
      return {
        title: block.caption,
        body: (
          <>
            <div className="rd-tile relative h-[30rem]">
              <Network
                nodes={block.nodes}
                edges={block.edges}
                avatar={40}
                insets={{ top: 56, right: 96, bottom: 48, left: 96 }}
              />
            </div>
            <Rows className="mt-8">
              {block.edges.map((r) => (
                <Row
                  key={r.id}
                  lead={
                    <Lead
                      sub={r.validFrom ? `since ${r.validFrom}` : undefined}
                    >
                      {relationName(r.type)}
                    </Lead>
                  }
                >
                  <p className="rd-callout text-rd-ink">
                    <RefLink
                      target={{ type: "entity", id: r.subject.id }}
                      plain
                      className={NAME_LINK}
                    >
                      {r.subject.name}
                    </RefLink>{" "}
                    <span className="text-rd-ink-3">
                      {relationName(r.type)}
                    </span>{" "}
                    <RefLink
                      target={{ type: "entity", id: r.object.id }}
                      plain
                      className={NAME_LINK}
                    >
                      {r.object.name}
                    </RefLink>
                  </p>
                  <MetaLine
                    standing={r.standing}
                    parts={[
                      r.proposed
                        ? "new relation type, flagged for review"
                        : null,
                    ]}
                    className="mt-1"
                  />
                </Row>
              ))}
            </Rows>
          </>
        ),
      };
    }
    case "sources": {
      const groups = new Map<string, typeof block.outlets>();
      for (const o of block.outlets) {
        groups.set(o.source.bloc, [...(groups.get(o.source.bloc) ?? []), o]);
      }
      const rows = [...groups].toSorted((a, b) => b[1].length - a[1].length);
      return {
        title: "Who’s reporting",
        note: `${block.outlets.length} outlets in ${rows.length} regions`,
        body: (
          <Rows>
            {rows.map(([bloc, outlets]) => (
              <Row key={bloc} lead={<Lead>{blocName(bloc)}</Lead>}>
                <ul className="space-y-1">
                  {outlets.map((o) => (
                    <li
                      key={o.source.id}
                      className="rd-callout flex justify-between gap-4"
                    >
                      <span className="text-rd-ink">{o.source.name}</span>
                      <span className="rd-footnote text-rd-ink-3 rd-num">
                        {o.claims} {o.claims === 1 ? "claim" : "claims"}
                      </span>
                    </li>
                  ))}
                </ul>
              </Row>
            ))}
            {block.silentBlocs.length > 0 && (
              <Row lead={<Lead>Not heard from</Lead>}>
                <p className="rd-callout text-rd-ink-2">
                  {block.silentBlocs.map(blocName).join(", ")}
                </p>
              </Row>
            )}
          </Rows>
        ),
      };
    }
    default: {
      return null;
    }
  }
};

// Sheets whose rows carry standing glyphs end with the key to them.
const KEYED = new Set<BlockView["kind"]>([
  "key_figures",
  "figures_over_time",
  "timeline",
  "whats_next",
  "rival_accounts",
  "map",
  "actors",
]);

/** A block opened in full over the page; Escape or a click outside closes it. */
export const BlockSheet = ({
  block,
  context,
  onClose,
}: {
  block: BlockView;
  // What the block belongs to, such as the story's title.
  context?: string;
  onClose: () => void;
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  // Opened once; unmounting removes it. Closing here would fire `close` and undo a re-run effect.
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }, []);
  const detail = detailOf(block);
  if (!detail) {
    return null;
  }
  return (
    // Escape closes the dialog natively; a click on the backdrop lands on the dialog itself.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events -- backdrop click mirrors Escape
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      aria-label={detail.title}
      className="reader rd-sheet m-auto max-h-[88vh] w-[min(56rem,calc(100vw-3rem))] overflow-y-auto rounded-[1.75rem] p-0"
    >
      <div className="px-12 pt-10 pb-12">
        <header className="mb-8 flex items-start justify-between gap-8">
          <div className="min-w-0">
            {context && <Eyebrow className="mb-1.5">{context}</Eyebrow>}
            <h2 className="rd-title-1 text-[1.75rem]">{detail.title}</h2>
            {detail.note && (
              <p className="rd-callout text-rd-ink-2 mt-1.5">{detail.note}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rd-press rd-focus bg-rd-tile hover:bg-rd-tile-hover text-rd-ink-2 -mr-2 flex size-9 shrink-0 items-center justify-center rounded-full"
          >
            <XIcon className="size-4" aria-hidden="true" />
          </button>
        </header>
        {detail.body}
        {KEYED.has(block.kind) && <StandingKey className="mt-8" />}
      </div>
    </dialog>
  );
};
