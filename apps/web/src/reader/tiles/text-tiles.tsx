import { formatQuantity } from "@world-ledger/reader/ledger";
import type { TileContent } from "@world-ledger/reader/tiles";
import type { ClaimView } from "@world-ledger/reader/views";
import { blocName } from "@world-ledger/reader/vocabulary";
import { cn } from "@world-ledger/ui/lib/utils";

import { Avatar } from "../avatar";
import { reader } from "../data";
import { StandingGlyph, StandingLabel, isAlarm } from "../marks";
import { TileBody } from "./frame";
import type { TileProps } from "./frame";

type Content<K extends TileContent["kind"]> = Extract<TileContent, { kind: K }>;

const DOLLARS = /^US dollars?\s*/iu;
const EUROS = /^euros?\s*/iu;

const BOUND_SIGN = /^(?<sign>[~≤]?)/u;

const currencyOf = (measure: string): string => {
  if (DOLLARS.test(measure)) {
    return "$";
  }
  return EUROS.test(measure) ? "€" : "";
};

/** A claim's figure as a headline number: currency first, bound as a sign. */
export const figureText = (claim: ClaimView): string => {
  const q = claim.quantity;
  if (!q) {
    return "—";
  }
  const text = formatQuantity(q);
  const currency = currencyOf(q.measure);
  // The bound sign leads the currency: ~$11B, not $~11B.
  const sign = BOUND_SIGN.exec(text)?.groups?.sign ?? "";
  return `${sign}${currency}${text.slice(sign.length)}`;
};

const QUOTE_EDGES = /^["“”]+|["“”]+$/gu;
const LOWER_START = /^\p{Ll}/u;

/** A source's words in our quotation marks: its own outer marks dropped, a cut-in start shown. */
export const quoted = (text: string): string => {
  const words = text.trim().replaceAll(QUOTE_EDGES, "");
  return `“${LOWER_START.test(words) ? "…" : ""}${words}”`;
};

const whoGives = (claim: ClaimView) =>
  claim.asserters[0]?.label ?? claim.sources[0]?.name ?? "";

export const FigureTile = ({ content, size }: TileProps<Content<"figure">>) => {
  const { claim } = content;
  const by = whoGives(claim);
  const footer = (
    <span className="inline-flex items-center gap-1.5">
      {isAlarm(claim.standing) && (
        <StandingGlyph standing={claim.standing} size={8} />
      )}
      {by && `Per ${by}`}
    </span>
  );
  if (size === "M") {
    return (
      <TileBody footer={footer}>
        <div className="grid h-full grid-cols-[auto_1fr] items-start gap-8">
          <div className="rd-figure text-rd-ink text-[3.5rem]">
            {figureText(claim)}
          </div>
          <div>
            <p className="rd-headline text-rd-ink line-clamp-2">
              {content.label}
            </p>
            <p className="rd-footnote text-rd-ink-2 mt-2 line-clamp-4">
              {claim.proposition}
            </p>
          </div>
        </div>
      </TileBody>
    );
  }
  return (
    <TileBody footer={footer}>
      <div className="rd-figure text-rd-ink text-[3.25rem]">
        {figureText(claim)}
      </div>
      <p className="rd-callout text-rd-ink-2 mt-3 line-clamp-3">
        {content.label}
      </p>
    </TileBody>
  );
};

const accountColumns = (stacked: boolean, count: number): string => {
  if (stacked) {
    return "grid-cols-1";
  }
  return count >= 3 ? "grid-cols-3" : "grid-cols-2";
};

const ACCOUNT_COLUMNS = { S: 2, M: 2, L: 2, W: 3, XL: 3 } as const;

export const DisputeTile = ({
  content,
  size,
  still,
}: TileProps<Content<"dispute">>) => {
  if (still) {
    // On a card: the question large, the sides named beneath it.
    return (
      <TileBody title={content.caption}>
        <p className="rd-title-2 text-rd-ink line-clamp-3">
          {content.question}
        </p>
        <div className="mt-auto flex flex-wrap items-center gap-2">
          {content.accounts.slice(0, 3).map((a, i) => (
            <span
              key={a.claim.id}
              className="rd-footnote text-rd-ink-2 inline-flex items-center gap-2"
            >
              {i > 0 && <span className="text-rd-ink-3">vs</span>}
              <span className="bg-rd-bg rounded-full px-2.5 py-1 font-medium">
                {a.party}
              </span>
            </span>
          ))}
        </div>
      </TileBody>
    );
  }
  const stacked = size === "L";
  const accounts = content.accounts.slice(0, ACCOUNT_COLUMNS[size]);
  return (
    <TileBody title={content.caption}>
      <p
        className={cn(
          "rd-title-3 text-rd-ink",
          stacked ? "line-clamp-3" : "line-clamp-2"
        )}
      >
        {content.question}
      </p>
      <div
        className={cn(
          "mt-4 grid flex-1 gap-x-5 gap-y-4",
          accountColumns(stacked, accounts.length)
        )}
      >
        {accounts.map((account) => (
          <div
            key={account.claim.id}
            className="border-rd-hair-2 flex min-w-0 flex-col border-l pl-3"
          >
            <div className="rd-label text-rd-ink line-clamp-1">
              {account.party}
            </div>
            <p
              className={cn(
                "rd-footnote text-rd-ink-2 mt-1",
                stacked ? "line-clamp-4" : "line-clamp-3"
              )}
            >
              {account.claim.proposition}
            </p>
            <StandingLabel
              standing={account.claim.standing}
              className="rd-footnote mt-auto pt-2"
            />
          </div>
        ))}
      </div>
    </TileBody>
  );
};

const QUOTE_LINES = {
  S: "line-clamp-3",
  M: "line-clamp-4",
  L: "line-clamp-[10]",
  W: "line-clamp-3",
  XL: "line-clamp-6",
} as const;

export const QuoteTile = ({ content, size }: TileProps<Content<"quote">>) => {
  const { quote } = content;
  const big = size === "L" || size === "W" || size === "XL";
  return (
    <TileBody title={content.caption}>
      <blockquote
        className={cn(
          "text-rd-ink",
          big ? "rd-title-2 font-semibold" : "rd-title-3 font-medium",
          QUOTE_LINES[size]
        )}
      >
        {quoted(quote.translation ?? quote.quote)}
      </blockquote>
      <div className="mt-auto flex items-center gap-2.5 pt-3">
        <Avatar
          name={quote.party.label}
          image={
            quote.party.entityId
              ? (reader.chip(quote.party.entityId)?.image ?? null)
              : null
          }
          size={28}
        />
        <div className="min-w-0">
          <div className="rd-label text-rd-ink line-clamp-1">
            {quote.party.label}
          </div>
          <div className="rd-footnote text-rd-ink-3 line-clamp-1">
            {quote.source.name}, {blocName(quote.source.bloc)}
            {quote.translation ? " · translated" : ""}
          </div>
        </div>
      </div>
    </TileBody>
  );
};

const dayFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  timeZone: "UTC",
});
const monthFormat = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  timeZone: "UTC",
});
const yearFormat = new Intl.DateTimeFormat("en-GB", {
  year: "numeric",
  timeZone: "UTC",
});

/** A date as a calendar leaf: the big part and the small part. */
export const dateLeaf = (
  at: string,
  precision: "day" | "week" | "month"
): [string, string] => {
  const date = new Date(at);
  if (precision === "month") {
    return [monthFormat.format(date), yearFormat.format(date)];
  }
  return [
    dayFormat.format(date),
    precision === "week"
      ? `${monthFormat.format(date)} · week`
      : monthFormat.format(date),
  ];
};

export const NextTile = ({
  content,
  size,
}: TileProps<Content<"whats_next">>) => {
  const [first] = content.items;
  if (size === "S" && first) {
    const [big, small] = dateLeaf(first.at, first.precision);
    return (
      <TileBody title={content.caption}>
        <div className="flex items-baseline gap-1.5">
          <span className="rd-figure text-rd-ink text-[2.75rem]">{big}</span>
          <span className="rd-headline text-rd-ink-2">{small}</span>
        </div>
        <p className="rd-callout text-rd-ink mt-3 line-clamp-3">
          {first.label}
        </p>
      </TileBody>
    );
  }
  return (
    <TileBody title={content.caption}>
      <ol className="flex flex-1 flex-col justify-around gap-2">
        {content.items.slice(0, size === "L" ? 6 : 3).map((item) => {
          const [big, small] = dateLeaf(item.at, item.precision);
          return (
            <li
              key={`${item.at}${item.label}`}
              className="grid grid-cols-[3.25rem_1fr] items-start gap-3"
            >
              <div className="leading-none">
                <div className="rd-figure text-rd-ink text-[1.375rem]">
                  {big}
                </div>
                <div className="rd-footnote text-rd-ink-3 mt-1">{small}</div>
              </div>
              <p className="rd-callout text-rd-ink line-clamp-2">
                {item.label}
              </p>
            </li>
          );
        })}
      </ol>
    </TileBody>
  );
};

const byBloc = (outlets: Content<"coverage">["outlets"]) => {
  const groups = new Map<string, string[]>();
  for (const o of outlets) {
    groups.set(o.source.bloc, [
      ...(groups.get(o.source.bloc) ?? []),
      o.source.name,
    ]);
  }
  return [...groups].toSorted((a, b) => b[1].length - a[1].length);
};

export const CoverageTile = ({
  content,
  size,
}: TileProps<Content<"coverage">>) => {
  const groups = byBloc(content.outlets);
  const silent = content.silentBlocs.map(blocName).join(", ");
  const footer = silent ? `Not heard from: ${silent}` : undefined;
  if (size === "S") {
    return (
      <TileBody title="Who's reporting" footer={footer}>
        <div className="rd-figure text-rd-ink text-[3.25rem]">
          {content.outlets.length}
        </div>
        <p className="rd-callout text-rd-ink-2 mt-3">
          outlets in {groups.length}{" "}
          {groups.length === 1 ? "region" : "regions"}
        </p>
      </TileBody>
    );
  }
  // Regions as bars: who is heard, and how loudly, before the names.
  const most = Math.max(1, ...groups.map(([, names]) => names.length));
  const rows = groups.slice(0, size === "M" ? 5 : 6);
  return (
    <TileBody
      title={`Who's reporting · ${content.outlets.length} outlets`}
      footer={footer}
    >
      <ul className="flex flex-1 flex-col justify-center gap-2">
        {rows.map(([bloc, names]) => (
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
                style={{ width: `${(names.length / most) * 100}%` }}
              />
              <span className="rd-footnote text-rd-ink-2 rd-num">
                {names.length}
              </span>
            </span>
            {size !== "M" && (
              <span className="rd-footnote text-rd-ink-3 truncate">
                {names.join(", ")}
              </span>
            )}
          </li>
        ))}
      </ul>
    </TileBody>
  );
};
