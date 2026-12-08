import { cn } from "@world-ledger/ui/lib/utils";
import { useDeferredValue, useId, useState } from "react";

import { CONTROL } from "@/console/ui";

import { useSearchView } from "../data/views";

// Choosing the other record of a correction (LEARNING-PLAN.md §4): from a short list the page
// already holds, filtered as the owner types, or from the ledger's search.

export interface Option {
  id: string;
  label: string;
  sub?: string;
}

const MAX_SHOWN = 8;

const Options = ({
  legend,
  options,
  value,
  onChange,
  empty,
}: {
  legend: string;
  options: Option[];
  value: string | null;
  onChange: (option: Option) => void;
  empty: string;
}) => (
  <fieldset className="space-y-1">
    <legend className="sr-only">{legend}</legend>
    {options.length === 0 && (
      <p className="text-rd-ink-3 text-[12px]">{empty}</p>
    )}
    {options.slice(0, MAX_SHOWN).map((o) => (
      <button
        key={o.id}
        type="button"
        aria-pressed={value === o.id}
        onClick={() => onChange(o)}
        className={cn(
          "rd-focus block w-full rounded-lg px-2.5 py-1.5 text-left text-[13px]",
          value === o.id
            ? "bg-rd-ink text-rd-bg"
            : "bg-rd-bg text-rd-ink hover:bg-rd-tile-hover"
        )}
      >
        <span className="line-clamp-2">{o.label}</span>
        {o.sub && (
          <span
            className={cn(
              "block text-[11px]",
              value === o.id ? "text-rd-bg/80" : "text-rd-ink-3"
            )}
          >
            {o.sub}
          </span>
        )}
      </button>
    ))}
  </fieldset>
);

const matches = (o: Option, q: string) =>
  `${o.label} ${o.sub ?? ""}`.toLowerCase().includes(q.toLowerCase());

/** One of a list the page holds, narrowed as the owner types. */
export const ListPick = ({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Option[];
  value: string | null;
  onChange: (option: Option) => void;
}) => {
  const field = useId();
  const [typed, setTyped] = useState("");
  const shown = typed.trim()
    ? options.filter((o) => matches(o, typed.trim()))
    : options;
  return (
    <div className="space-y-1.5">
      <label htmlFor={field} className="text-rd-ink-3 block text-[12px]">
        {label}
      </label>
      {options.length > MAX_SHOWN && (
        <input
          id={field}
          type="search"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder="Narrow the list"
          className={cn(CONTROL, "placeholder:text-rd-ink-3 w-full")}
        />
      )}
      <Options
        legend={label}
        options={shown}
        value={value}
        onChange={onChange}
        empty="Nothing else to choose here."
      />
    </div>
  );
};

/** A story or an entity from the ledger's search. */
export const SearchPick = ({
  label,
  kind,
  exclude,
  value,
  onChange,
}: {
  label: string;
  kind: "story" | "entity";
  exclude: string;
  value: string | null;
  onChange: (option: Option) => void;
}) => {
  const field = useId();
  const [typed, setTyped] = useState("");
  const q = useDeferredValue(typed.trim());
  const search = useSearchView(q, false);
  const hits =
    search.data?.groups
      .find((g) => g.kind === kind)
      ?.hits.filter((h) => h.ref.id !== exclude)
      .map((h) => ({
        id: h.ref.id,
        label: h.title,
        ...(h.subtitle ? { sub: h.subtitle } : {}),
      })) ?? [];
  return (
    <div className="space-y-1.5">
      <label htmlFor={field} className="text-rd-ink-3 block text-[12px]">
        {label}
      </label>
      <input
        id={field}
        type="search"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        placeholder={kind === "story" ? "Search stories" : "Search names"}
        className={cn(CONTROL, "placeholder:text-rd-ink-3 w-full")}
      />
      {q.length > 0 && (
        <Options
          legend={label}
          options={hits}
          value={value}
          onChange={onChange}
          empty={search.isPending ? "Searching…" : "Nothing found."}
        />
      )}
    </div>
  );
};
