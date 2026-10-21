import { ORPCError } from "@orpc/server";
import {
  entityViewSchema,
  graphViewSchema,
} from "@world-ledger/reader/views/entity";
import { methodViewSchema } from "@world-ledger/reader/views/method";
import { peekSchema, peekTargetSchema } from "@world-ledger/reader/views/peek";
import { searchViewSchema } from "@world-ledger/reader/views/search";
import {
  feedCursorSchema,
  feedPageSchema,
  homeViewSchema,
  storyViewSchema,
} from "@world-ledger/reader/views/story";
import { topicViewSchema } from "@world-ledger/reader/views/topic";
import { whyViewSchema } from "@world-ledger/reader/views/why";
import { z } from "zod";

import { isOwner, protectedProcedure } from "../index";
import {
  loadBusiestEntity,
  loadEntityView,
  loadGraphView,
} from "../views/entity";
import { countUpdatesSince, loadFeedPage } from "../views/feed";
import { loadHomeView } from "../views/home";
import { loadPeek } from "../views/peek";
import { loadSearchView } from "../views/search";
import { loadStoryView } from "../views/story";
import { loadTopicView } from "../views/topic";
import { loadMethodView, loadWhy } from "../views/why";

// The reader's views (ARCHITECTURE.md §7): one procedure per view, each answering with a view the
// reader's assembler drew from the D1 records it needs, checked against the view's schema.

const MAX_DEPTH = 3;
const DEFAULT_DEPTH = 2;
const MAX_QUERY = 200;
const PALETTE_HITS = 5;
const PAGE_HITS = 25;

const FEED_PAGE = 60;

const id = z.string().min(1).max(64);
const byId = z.object({ id });
// The part of the ledger a feed covers: everything, one topic's stories, or one story.
const feedScope = z.object({ topicId: id.optional(), storyId: id.optional() });

const found = <T>(view: T | null, what: string): T => {
  if (view === null) {
    throw new ORPCError("NOT_FOUND", { message: `No ${what} with that ID` });
  }
  return view;
};

export const readerRouter = {
  home: protectedProcedure
    .output(homeViewSchema)
    .handler(({ context }) => loadHomeView(context.db)),

  story: protectedProcedure
    .input(byId)
    .output(storyViewSchema)
    .handler(async ({ context, input }) =>
      found(
        await loadStoryView(context.db, input.id, {
          owner: isOwner(context.session),
        }),
        "story"
      )
    ),

  entity: protectedProcedure
    .input(byId)
    .output(entityViewSchema)
    .handler(async ({ context, input }) =>
      found(
        await loadEntityView(context.db, input.id, {
          owner: isOwner(context.session),
        }),
        "entity"
      )
    ),

  topic: protectedProcedure
    .input(byId)
    .output(topicViewSchema)
    .handler(async ({ context, input }) =>
      found(await loadTopicView(context.db, input.id), "topic")
    ),

  graph: protectedProcedure
    .input(
      z.object({
        // Without a centre, the graph opens on the entity with the most relations.
        center: z.string().min(1).max(64).optional(),
        depth: z.number().int().min(1).max(MAX_DEPTH).default(DEFAULT_DEPTH),
      })
    )
    .output(graphViewSchema)
    .handler(async ({ context, input }) => {
      const center = input.center ?? (await loadBusiestEntity(context.db));
      return found(
        center ? await loadGraphView(context.db, center, input.depth) : null,
        "entity"
      );
    }),

  // Why a claim has its label: the rule, the editor's judged dimensions and its words.
  why: protectedProcedure
    .input(byId)
    .output(whyViewSchema)
    .handler(async ({ context, input }) =>
      found(await loadWhy(context.db, input.id), "claim")
    ),

  method: protectedProcedure
    .output(methodViewSchema)
    .handler(({ context }) => loadMethodView(context.db)),

  peek: protectedProcedure
    .input(peekTargetSchema)
    .output(peekSchema)
    .handler(async ({ context, input }) =>
      found(await loadPeek(context.db, input), input.type)
    ),

  // Older moments than a page first showed, a page at a time.
  feed: protectedProcedure
    .input(feedScope.extend({ before: feedCursorSchema }))
    .output(feedPageSchema)
    .handler(({ context, input }) =>
      loadFeedPage(context.db, input.before, FEED_PAGE, input)
    ),

  // How many updates have landed in a page's part of the ledger since it was drawn.
  updates: protectedProcedure
    .input(feedScope.extend({ since: z.number() }))
    .output(z.object({ count: z.number() }))
    .handler(async ({ context, input }) => ({
      count: await countUpdatesSince(context.db, input.since, input),
    })),

  search: protectedProcedure
    .input(
      z.object({
        q: z.string().max(MAX_QUERY),
        // The palette shows a few of each kind; the results page more.
        full: z.boolean().default(false),
      })
    )
    .output(searchViewSchema)
    .handler(({ context, input }) =>
      loadSearchView(context.db, input.q, input.full ? PAGE_HITS : PALETTE_HITS)
    ),
};
