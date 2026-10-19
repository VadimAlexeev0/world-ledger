import { cn } from "@world-ledger/ui/lib/utils";

import type { AssertionRow, ClaimQuantity, ClaimRow } from "@/lib/api-types";
import { dayKey, formatEventTime, formatQuantity } from "@/lib/format";

import { ClaimParties, claimAnchor } from "./claim-list";
import { TrustDot } from "./trust-badge";

type Counted = ClaimRow & { quantity: ClaimQuantity };

const dayOf = (c: ClaimRow) => (c.timeStart ? dayKey(c.timeStart) : null);

/** The figures in one measure, in time order; differing figures for one day are rival accounts. */
const groupFigures = (claims: ClaimRow[]) => {
  const groups = new Map<string, Counted[]>();
  for (const c of claims) {
    if (c.quantity) {
      const key = c.quantity.measure.trim().toLowerCase();
      const group = groups.get(key) ?? [];
      group.push({ ...c, quantity: c.quantity });
      groups.set(key, group);
    }
  }
  return [...groups.entries()].map(([measure, list]) => {
    const sorted = list.toSorted(
      (a, b) => (a.timeStart?.getTime() ?? 0) - (b.timeStart?.getTime() ?? 0)
    );
    const days = new Set(sorted.map(dayOf));
    const differ = sorted.some((a, index) =>
      sorted
        .slice(index + 1)
        .some(
          (b) =>
            dayOf(a) === dayOf(b) &&
            formatQuantity(a.quantity) !== formatQuantity(b.quantity)
        )
    );
    return { measure, figures: sorted, dated: days.size > 1, differ };
  });
};

/** What the reports count, and who gives each figure: successive figures in order, rival ones flagged. */
const Figures = ({
  claims,
  assertions,
  numbers,
  onRef,
}: {
  claims: ClaimRow[];
  assertions: Map<string, AssertionRow[]>;
  numbers: Map<string, number>;
  onRef: (claimId: string) => void;
}) => {
  const groups = groupFigures(claims);
  if (groups.length === 0) {
    return null;
  }
  return (
    <dl className="max-w-[44rem] divide-y border-y">
      {groups.map(({ measure, figures, dated, differ }) => (
        <div
          key={measure}
          className="grid gap-x-4 gap-y-1 py-2.5 sm:grid-cols-[9rem_minmax(0,1fr)]"
        >
          <dt className="pt-1">
            <span className="smallcaps text-muted-foreground text-[10px]">
              {measure}
            </span>
            {differ ? (
              <span className="text-trust-contested mt-0.5 block text-[11px]">
                Accounts differ
              </span>
            ) : null}
          </dt>
          <dd>
            <ul
              className={cn(
                "flex flex-wrap gap-x-6 gap-y-2",
                differ && "sm:flex-nowrap"
              )}
            >
              {figures.map((c) => (
                <li key={c.id} className="min-w-0">
                  <a
                    href={`#${claimAnchor(c.id)}`}
                    onClick={() => onRef(c.id)}
                    aria-label={`${formatQuantity(c.quantity)} ${measure}, claim ${numbers.get(c.id) ?? ""}`}
                    className="font-display inline-flex items-center gap-1.5 text-[17px] tabular-nums underline-offset-[3px] hover:underline"
                  >
                    {c.trustLabel ? <TrustDot label={c.trustLabel} /> : null}
                    {formatQuantity(c.quantity)}
                  </a>
                  {dated && c.timeStart ? (
                    <time
                      dateTime={c.timeStart.toISOString()}
                      className="text-muted-foreground ml-1.5 font-mono text-[11px]"
                    >
                      {formatEventTime(c.timeStart, c.timePrecision ?? "day")}
                    </time>
                  ) : null}
                  <ClaimParties assertions={assertions.get(c.id) ?? []} />
                </li>
              ))}
            </ul>
          </dd>
        </div>
      ))}
    </dl>
  );
};

export default Figures;
