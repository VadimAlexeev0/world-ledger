import { ORPCError } from "@orpc/server";
import {
  entityViewSchema,
  graphViewSchema,
} from "@world-ledger/views/views/entity";
import { methodViewSchema } from "@world-ledger/views/views/method";
import { peekSchema, peekTargetSchema } from "@world-ledger/views/views/peek";
import { searchViewSchema } from "@world-ledger/views/views/search";
import { ledgerStatusSchema } from "@world-ledger/views/views/status";
import {
  feedCursorSchema,
  feedPageSchema,
  homeViewSchema,
  storyViewSchema,
} from "@world-ledger/views/views/story";
import { topicViewSchema } from "@world-ledger/views/views/topic";
import { whyViewSchema } from "@world-ledger/views/views/why";
import { z } from "zod";

import type { Context } from "../context";
import { isOwner, publicProcedure } from "../index";
import { cachedView } from "../views/cache";
import {
  loadBusiestEntity,
  loadEntityView,
  loadGraphView,
} from "../views/entity";
import { countUpdatesSince, loadFeedPage } from "../views/feed";
import { loadHomeView } from "../views/home";
import { loadPeek } from "../views/peek";
import { loadSearchView } from "../views/search";
import { loadLedgerStatus } from "../views/status";
import { loadStoryView } from "../views/story";
import { loadTopicView } from "../views/topic";
import { loadMethodView, loadWhy } from "../views/why";

// The reader's views (architecture.md §7): one procedure per view, each answering with a view the
// reader's assembler drew from the D1 records it needs, checked against the view's schema.
//
// Reading needs no account: every procedure here answers anyone, with what is visible. Only the
// owner, signed in, is shown more (a hidden page still opens for them). Everything that changes
// the ledger or spends is in the owner's router.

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

// Every reader shares a view drawn at the ledger's current change (views/cache.ts). The owner's
// story and entity pages differ (a hidden page still opens for them), so they are drawn afresh.
const shared = <T>(
  context: Pick<Context, "db">,
  key: string,
  draw: () => Promise<T>
): Promise<T> => cachedView(context.db, key, draw);

export const readerRouter = {
  home: publicProcedure
    .output(homeViewSchema)
    .handler(({ context }) =>
      shared(context, "home", () => loadHomeView(context.db))
    ),

  story: publicProcedure
    .input(byId)
    .output(storyViewSchema)
    .handler(async ({ context, input }) => {
      const owner = isOwner(context.session);
      const draw = () => loadStoryView(context.db, input.id, { owner });
      return found(
        owner ? await draw() : await shared(context, `story:${input.id}`, draw),
        "story"
      );
    }),

  entity: publicProcedure
    .input(byId)
    .output(entityViewSchema)
    .handler(async ({ context, input }) => {
      const owner = isOwner(context.session);
      const draw = () => loadEntityView(context.db, input.id, { owner });
      return found(
        owner
          ? await draw()
          : await shared(context, `entity:${input.id}`, draw),
        "entity"
      );
    }),

  topic: publicProcedure
    .input(byId)
    .output(topicViewSchema)
    .handler(async ({ context, input }) =>
      found(
        await shared(context, `topic:${input.id}`, () =>
          loadTopicView(context.db, input.id)
        ),
        "topic"
      )
    ),

  graph: publicProcedure
    .input(
      z.object({
        // Without a centre, the graph opens on the entity with the most relations.
        center: z.string().min(1).max(64).optional(),
        depth: z.number().int().min(1).max(MAX_DEPTH).default(DEFAULT_DEPTH),
      })
    )
    .output(graphViewSchema)
    .handler(async ({ context, input }) =>
      found(
        await shared(
          context,
          `graph:${input.center ?? ""}:${input.depth}`,
          async () => {
            const center =
              input.center ?? (await loadBusiestEntity(context.db));
            return center
              ? loadGraphView(context.db, center, input.depth)
              : null;
          }
        ),
        "entity"
      )
    ),

  // Why a claim has its label: the rule, the editor's judged dimensions and its words.
  why: publicProcedure
    .input(byId)
    .output(whyViewSchema)
    .handler(async ({ context, input }) =>
      found(
        await shared(context, `why:${input.id}`, () =>
          loadWhy(context.db, input.id)
        ),
        "claim"
      )
    ),

  // Whether the ledger is being added to. Not cached: it follows the owner's switch at once.
  status: publicProcedure
    .output(ledgerStatusSchema)
    .handler(({ context }) => loadLedgerStatus(context.db)),

  method: publicProcedure
    .output(methodViewSchema)
    .handler(({ context }) =>
      shared(context, "method", () => loadMethodView(context.db))
    ),

  peek: publicProcedure
    .input(peekTargetSchema)
    .output(peekSchema)
    .handler(async ({ context, input }) =>
      found(
        await shared(context, `peek:${JSON.stringify(input)}`, () =>
          loadPeek(context.db, input)
        ),
        input.type
      )
    ),

  // Older moments than a page first showed, a page at a time.
  feed: publicProcedure
    .input(feedScope.extend({ before: feedCursorSchema }))
    .output(feedPageSchema)
    .handler(({ context, input }) =>
      shared(context, `feed:${JSON.stringify(input)}`, () =>
        loadFeedPage(context.db, input.before, FEED_PAGE, input)
      )
    ),

  // How many updates have landed in a page's part of the ledger since it was drawn.
  updates: publicProcedure
    .input(feedScope.extend({ since: z.number() }))
    .output(z.object({ count: z.number() }))
    .handler(async ({ context, input }) => ({
      count: await countUpdatesSince(context.db, input.since, input),
    })),

  search: publicProcedure
    .input(
      z.object({
        q: z.string().max(MAX_QUERY),
        // The palette shows a few of each kind; the results page more.
        full: z.boolean().default(false),
      })
    )
    .output(searchViewSchema)
    .handler(({ context, input }) =>
      shared(
        context,
        `search:${input.full ? "page" : "palette"}:${input.q}`,
        () =>
          loadSearchView(
            context.db,
            input.q,
            input.full ? PAGE_HITS : PALETTE_HITS
          )
      )
    ),
};
