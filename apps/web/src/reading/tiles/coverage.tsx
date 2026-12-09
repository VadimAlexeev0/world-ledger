import { cn } from "@world-ledger/ui/lib/utils";
import { outletsByBloc } from "@world-ledger/views/coverage";
import { plural } from "@world-ledger/views/format";
import type { TileOf } from "@world-ledger/views/views/blocks";
import { blocName } from "@world-ledger/views/vocabulary";

import { TileBody } from "./frame";
import type { TileProps } from "./frame";

// As many outlets as a small tile names one under another.
const NAMED_OUTLETS = 3;

/** Who is reporting: how many outlets, from which blocs, and who is silent. */
export const CoverageTile = ({
  content,
  size,
  compact,
}: TileProps<TileOf<"coverage">>) => {
  const groups = outletsByBloc(content.outlets);
  const silent = content.silentBlocs.map(blocName).join(", ");
  const footer = silent ? `Not heard from: ${silent}` : undefined;
  if ((size === "S" || compact) && content.outlets.length <= NAMED_OUTLETS) {
    // A few outlets are names, not a count: "2 outlets in 2 regions" in a large figure told less
    // than the two names (9 Dec, design.md §6).
    return (
      <TileBody title="Who’s reporting">
        <ul className="flex flex-1 flex-col justify-center gap-2">
          {content.outlets.map((outlet) => (
            <li key={outlet.source.id}>
              <span className="rd-callout text-rd-ink line-clamp-1 font-semibold">
                {outlet.source.name}
              </span>
              <span className="rd-footnote text-rd-ink-3">
                {blocName(outlet.source.bloc)}
              </span>
            </li>
          ))}
        </ul>
      </TileBody>
    );
  }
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
  const [only] = content.outlets;
  const [onlyGroup] = groups;
  if (content.outlets.length === 1 && only && onlyGroup) {
    // One outlet is a sentence, not a chart: a single bar of 1 told nothing (design.md §6).
    return (
      <TileBody title="Who’s reporting">
        <div className="flex flex-1 flex-col justify-center">
          <p className="rd-title-3 text-rd-ink">{only.source.name}</p>
          {/* Its region under it, as in the list of a few: "from West" read wrongly (9 Dec). */}
          <p className="rd-footnote text-rd-ink-3">{blocName(onlyGroup[0])}</p>
          <p className="rd-callout text-rd-ink-2 mt-2">
            The only outlet reporting this so far.
          </p>
          {silent && (
            <p className="rd-footnote text-rd-ink-3 mt-3 line-clamp-2">
              Not heard from: {silent}
            </p>
          )}
        </div>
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
            {/* Bars of one each compare nothing: one outlet a region is named instead. */}
            {most === 1 ? (
              <span className="rd-footnote text-rd-ink-2 truncate">
                {list.map((o) => o.source.name).join(", ")}
              </span>
            ) : (
              <span className="flex items-center gap-2">
                <span
                  className="bg-rd-ink-3/60 h-1.5 rounded-full"
                  style={{ width: `${(list.length / most) * 100}%` }}
                />
                <span className="rd-footnote text-rd-ink-2 rd-num">
                  {list.length}
                </span>
              </span>
            )}
            {size !== "M" && most > 1 && (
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
