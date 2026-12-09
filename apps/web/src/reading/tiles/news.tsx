import type { TileOf } from "@world-ledger/views/views/blocks";
import { roleWord } from "@world-ledger/views/vocabulary";

import { Ago } from "../ago";
import { RefLink } from "../peek/ref-link";
import { TileBody } from "./frame";
import type { TileProps } from "./frame";

const SHOWN = { S: 2, M: 3, L: 6, W: 3, XL: 6 } as const;

/** The stories an entity is in now, newest first, with its part in each. */
export const NewsTile = ({
  content,
  size,
  still,
  compact,
}: TileProps<TileOf<"news">>) => (
  <TileBody title={content.caption}>
    {/* Read from the top like any list: spread over a tall tile, two stories sat far apart. */}
    <ul className="flex flex-1 flex-col gap-4">
      {content.stories.slice(0, compact ? 2 : SHOWN[size]).map((s) => (
        <li key={s.id} className="min-w-0">
          <div className="rd-callout line-clamp-1 font-semibold">
            {still ? (
              s.title
            ) : (
              <RefLink
                target={{ type: "story", id: s.id }}
                plain
                className="hover:underline"
              >
                {s.title}
              </RefLink>
            )}
          </div>
          <div className="rd-footnote text-rd-ink-3">
            {roleWord(s.role)} · <Ago at={s.updatedAt} />
          </div>
        </li>
      ))}
    </ul>
  </TileBody>
);
