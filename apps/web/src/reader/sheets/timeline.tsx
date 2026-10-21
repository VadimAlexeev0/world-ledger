import { formatWhen, plural } from "@world-ledger/reader/format";
import type { BlockOf } from "@world-ledger/reader/views/blocks";

import { MetaLine, Row, Rows } from "../detail";
import { RefLink } from "../peek/ref-link";
import { Lead, NAME_LINK } from "./parts";
import type { Detail } from "./parts";

/** Every event on the timeline, oldest first, each a way into its section of the story. */
export const timelineDetail = (
  block: BlockOf<"timeline">,
  now: number
): Detail => ({
  title: block.caption,
  note: `${plural(block.entries.length, "event", "events")}, oldest first`,
  keyed: true,
  body: (
    <Rows>
      {block.entries.map((entry) => (
        <Row
          key={entry.eventId}
          lead={
            <Lead sub={entry.background ? "Earlier" : undefined}>
              {formatWhen(entry.when, now)}
            </Lead>
          }
        >
          <RefLink
            target={{
              type: "event",
              id: entry.eventId,
              storyId: entry.storyId,
            }}
            plain
            className={`rd-headline text-rd-ink ${NAME_LINK}`}
          >
            {entry.headline}
          </RefLink>
          <MetaLine
            standing={entry.standing}
            parts={[entry.place, plural(entry.sources, "outlet", "outlets")]}
            className="mt-1"
          />
        </Row>
      ))}
    </Rows>
  ),
});
