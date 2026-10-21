import { formatAgo, typeName } from "@world-ledger/reader/format";
import type { TileOf } from "@world-ledger/reader/views/blocks";

import { useNow } from "../data/now";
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
}: TileProps<TileOf<"news">>) => {
  const now = useNow();
  return (
    <TileBody title={content.caption}>
      <ul className="flex flex-1 flex-col justify-around gap-2">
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
              {typeName(s.role)} · {formatAgo(s.updatedAt, now)}
            </div>
          </li>
        ))}
      </ul>
    </TileBody>
  );
};
