import type { Block, StoryEditorial } from "../contract";
import type { ClaimRecord, EventRecord } from "../records";
import { combineStandings } from "../standing";
import type { BlockView, TimelineEntry } from "../views/blocks";
import {
  centralStanding,
  claimById,
  claimStanding,
  sentenceView,
  stripOf,
} from "./claims";
import type { LedgerIndex } from "./ledger-index";
import {
  actorsBlock,
  mapBlock,
  quotesBlock,
  seriesBlock,
  sourcesBlock,
} from "./visuals";

// A side's name heads its column, so it opens with a capital whatever the editor's sentence did:
// "the UN" over its account (9 Dec).
const headingCase = (name: string): string =>
  name.charAt(0).toUpperCase() + name.slice(1);

// The editor chooses blocks and their items by ID; code computes everything they display.

/** An event's headline: the editor's shorter one where there is one. */
export const headlineOf = (ix: LedgerIndex, event: EventRecord): string =>
  ix.stories.get(event.storyId)?.eventHeadlines[event.id] ??
  ix.storyRecords.get(event.storyId)?.eventHeadlines[event.id] ??
  event.headline;

export const timelineEntry = (
  ix: LedgerIndex,
  event: EventRecord
): TimelineEntry => {
  const eventClaims = ix.claimsByEvent.get(event.id) ?? [];
  return {
    eventId: event.id,
    storyId: event.storyId,
    when: { at: event.timeStart, precision: event.timePrecision },
    headline: headlineOf(ix, event),
    place: event.place,
    background: event.background,
    scheduled: event.scheduled,
    standing: centralStanding(eventClaims),
    sources: stripOf(ix, eventClaims).sources,
  };
};

export const storyClaims = (ix: LedgerIndex, storyId: string): ClaimRecord[] =>
  (ix.eventsByStory.get(storyId) ?? []).flatMap(
    (e) => ix.claimsByEvent.get(e.id) ?? []
  );

// writing.md §3 (9 Dec): a dispute's sides are claims linked as rivals. Editions written before
// editor-14 paired unlinked claims, some no disagreement at all (a president's "no issue with
// Hezbollah as a party" against his own "the issue is its weapons"), so pages draw only linked ones.
const DISPUTE_KINDS: ReadonlySet<string> = new Set(["contradicts", "competes"]);

const linkedSides = (
  ix: LedgerIndex,
  accounts: readonly { claimId: string }[]
): boolean => {
  const ids = [...new Set(accounts.map((a) => a.claimId))];
  return (
    ids.length >= 2 &&
    ids.every((id) =>
      (ix.rivalsByClaim.get(id) ?? []).some(
        (r) =>
          DISPUTE_KINDS.has(r.kind) &&
          r.claimId !== id &&
          ids.includes(r.claimId)
      )
    )
  );
};

/** One block of a story's edition as the reader sees it. */
export const blockView = (
  ix: LedgerIndex,
  block: Block,
  storyId: string
): BlockView | null => {
  switch (block.kind) {
    case "key_figures": {
      return {
        kind: block.kind,
        caption: block.caption,
        items: block.items.flatMap((item) => {
          const claim = claimById(ix, item.claimId);
          return claim ? [{ label: item.label, claim }] : [];
        }),
      };
    }
    case "figures_over_time": {
      return seriesBlock(ix, block);
    }
    case "timeline": {
      return {
        kind: block.kind,
        caption: block.caption,
        size: block.size ?? null,
        entries: block.eventIds
          .flatMap((id) => {
            const event = ix.events.get(id);
            return event ? [timelineEntry(ix, event)] : [];
          })
          .toSorted((a, b) => a.when.at - b.when.at),
      };
    }
    case "whats_next": {
      return {
        kind: block.kind,
        caption: block.caption,
        size: block.size ?? null,
        items: block.items.map((item) => ({
          at: item.at,
          precision: item.precision,
          label: item.label,
          standing: combineStandings(
            item.cites.map((id) => claimStanding(ix, id))
          ),
          claimIds: item.cites,
        })),
      };
    }
    case "rival_accounts": {
      const disputes = block.disputes
        .filter((dispute) => linkedSides(ix, dispute.accounts))
        .map((dispute) => ({
          question: dispute.question,
          accounts: dispute.accounts.flatMap((account) => {
            const claim = claimById(ix, account.claimId);
            return claim ? [{ party: headingCase(account.party), claim }] : [];
          }),
        }));
      return disputes.length > 0
        ? {
            kind: block.kind,
            caption: block.caption,
            size: block.size ?? null,
            disputes,
          }
        : null;
    }
    case "quotes": {
      return quotesBlock(ix, block);
    }
    case "map": {
      return mapBlock(ix, block);
    }
    case "actors": {
      return actorsBlock(ix, block);
    }
    case "facts": {
      return {
        kind: block.kind,
        title: block.title,
        sentences: block.sentences.map((s) => sentenceView(ix, s)),
      };
    }
    case "analysis": {
      return {
        kind: block.kind,
        sentences: block.sentences.map((s) => sentenceView(ix, s)),
      };
    }
    case "sources": {
      return sourcesBlock(ix, storyClaims(ix, storyId));
    }
    default: {
      return null;
    }
  }
};

/**
 * A timeline tells what has happened; where the story also has a "Coming up", an event still to
 * come is left to that, so one date is not shown twice (design.md §6).
 */
const pastOnly = (ix: LedgerIndex, view: BlockView): BlockView | null => {
  if (view.kind !== "timeline") {
    return view;
  }
  const entries = view.entries.filter(
    (e) => !(e.scheduled && e.when.at > ix.now)
  );
  return entries.length > 0 ? { ...view, entries } : null;
};

export const blockViews = (
  ix: LedgerIndex,
  story: Pick<StoryEditorial, "id" | "blocks">
): BlockView[] => {
  const views = story.blocks.flatMap((b) => {
    const view = blockView(ix, b, story.id);
    return view ? [view] : [];
  });
  return views.some((v) => v.kind === "whats_next")
    ? views.flatMap((v) => {
        const kept = pastOnly(ix, v);
        return kept ? [kept] : [];
      })
    : views;
};
