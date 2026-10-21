import { outletsByBloc } from "@world-ledger/reader/coverage";
import { plural } from "@world-ledger/reader/format";
import type { TileOf } from "@world-ledger/reader/views/blocks";
import { blocName } from "@world-ledger/reader/vocabulary";
import { cn } from "@world-ledger/ui/lib/utils";

import { TileBody } from "./frame";
import type { TileProps } from "./frame";

/** Who is reporting: how many outlets, from which blocs, and who is silent. */
export const CoverageTile = ({
  content,
  size,
  compact,
}: TileProps<TileOf<"coverage">>) => {
  const groups = outletsByBloc(content.outlets);
  const silent = content.silentBlocs.map(blocName).join(", ");
  const footer = silent ? `Not heard from: ${silent}` : undefined;
  if (size === "S" || compact) {
    return (
      <TileBody title="Who’s reporting" footer={compact ? undefined : footer}>
        <div className="rd-figure text-rd-ink text-figure-l">
          {content.outlets.length}
        </div>
        <p className="rd-callout text-rd-ink-2 mt-3">
          {content.outlets.length === 1 ? "outlet" : "outlets"} in{" "}
          {plural(groups.length, "region", "regions")}
        </p>
      </TileBody>
    );
  }
  // Regions as bars: who is heard, and how loudly, before the names.
  const most = Math.max(1, ...groups.map(([, list]) => list.length));
  const rows = groups.slice(0, size === "M" ? 5 : 6);
  return (
    <TileBody
      title={`Who’s reporting · ${plural(content.outlets.length, "outlet", "outlets")}`}
      footer={footer}
    >
      <ul className="flex flex-1 flex-col justify-center gap-2">
        {rows.map(([bloc, list]) => (
          <li
            key={bloc}
            className={cn(
              "grid items-center gap-3",
              size === "M"
                ? "grid-cols-[7rem_1fr]"
                : "grid-cols-[8rem_minmax(0,1fr)_minmax(0,1.6fr)]"
            )}
          >
            <span className="rd-footnote text-rd-ink truncate font-medium">
              {blocName(bloc)}
            </span>
            <span className="flex items-center gap-2">
              <span
                className="bg-rd-ink-3/60 h-1.5 rounded-full"
                style={{ width: `${(list.length / most) * 100}%` }}
              />
              <span className="rd-footnote text-rd-ink-2 rd-num">
                {list.length}
              </span>
            </span>
            {size !== "M" && (
              <span className="rd-footnote text-rd-ink-3 truncate">
                {list.map((o) => o.source.name).join(", ")}
              </span>
            )}
          </li>
        ))}
      </ul>
    </TileBody>
  );
};
