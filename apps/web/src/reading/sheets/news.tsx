import { plural } from "@world-ledger/views/format";
import type { BlockOf } from "@world-ledger/views/views/blocks";
import { roleWord } from "@world-ledger/views/vocabulary";

import { Ago } from "../ago";
import { Row, Rows } from "../detail";
import { RefLink } from "../peek/ref-link";
import { Lead, NAME_LINK } from "./parts";
import type { Detail } from "./parts";

/** Every story the entity is in, newest first, with its part in each. */
export const newsDetail = (block: BlockOf<"news">): Detail => ({
  title: block.caption,
  note: plural(block.stories.length, "story", "stories"),
  keyed: false,
  body: (
    <Rows>
      {block.stories.map((s) => (
        <Row
          key={s.id}
          lead={<Lead sub={<Ago at={s.updatedAt} />}>{roleWord(s.role)}</Lead>}
        >
          <RefLink
            target={{ type: "story", id: s.id }}
            plain
            className={`rd-headline text-rd-ink ${NAME_LINK}`}
          >
            {s.title}
          </RefLink>
        </Row>
      ))}
    </Rows>
  ),
});
