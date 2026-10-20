import { formatWhen, plural } from "@world-ledger/reader/format";
import type { BlockOf } from "@world-ledger/reader/views/blocks";

import { Row, Rows } from "../detail";
import { RefLink } from "../peek/ref-link";
import { Lead, NAME_LINK } from "./parts";
import type { Detail } from "./parts";

/** Every story on the arc, oldest first, with its span and how far it has gone. */
export const arcDetail = (block: BlockOf<"arc">, now: number): Detail => ({
  title: block.caption,
  note: `${plural(block.stories.length, "story", "stories")}, oldest first`,
  keyed: false,
  body: (
    <Rows>
      {block.stories.map((s) => (
        <Row
          key={s.id}
          lead={
            <Lead sub={s.status === "developing" ? "Developing" : "Settled"}>
              {formatWhen({ at: s.start, precision: "day" }, now)}
            </Lead>
          }
        >
          <RefLink
            target={{ type: "story", id: s.id }}
            plain
            className={`rd-headline text-rd-ink ${NAME_LINK}`}
          >
            {s.title}
          </RefLink>
          <p className="rd-footnote text-rd-ink-3 mt-1">
            {plural(s.events, "event", "events")} to{" "}
            {formatWhen({ at: s.end, precision: "day" }, now)}
          </p>
        </Row>
      ))}
    </Rows>
  ),
});
