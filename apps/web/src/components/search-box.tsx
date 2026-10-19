import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";
import { SearchIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";

import { formatEventTime, humanize } from "@/lib/format";
import { orpc } from "@/utils/orpc";

import { TrustBadge } from "./trust-badge";

const DEBOUNCE_MS = 180;
const MIN_QUERY = 2;

const useDebounced = (value: string, ms: number) => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
};

const resultLink =
  "flex items-baseline justify-between gap-3 px-3 py-1.5 text-sm outline-none hover:bg-muted focus-visible:bg-muted";

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <li>
    <h3 className="smallcaps text-muted-foreground border-b px-3 pt-2 pb-1 text-[10px]">
      {title}
    </h3>
    <ul className="py-1">{children}</ul>
  </li>
);

const isTypingTarget = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/** Command-style search over entities, events and theses. "/" or Ctrl+K focuses it. */
const SearchBox = () => {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const query = useDebounced(q.trim(), DEBOUNCE_MS);
  const enabled = query.length >= MIN_QUERY;
  const { data, isFetching } = useQuery(
    orpc.ledger.search.queryOptions({ input: { q: query }, enabled })
  );

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const shortcut =
        (event.key === "k" && (event.metaKey || event.ctrlKey)) ||
        (event.key === "/" && !isTypingTarget(event.target));
      if (shortcut) {
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const links = () => [
    ...(panelRef.current?.querySelectorAll<HTMLAnchorElement>(
      "a[data-result]"
    ) ?? []),
  ];

  const close = () => {
    setOpen(false);
    setQ("");
  };

  const onInputKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      links()[0]?.focus();
    } else if (event.key === "Escape") {
      close();
      inputRef.current?.blur();
    } else if (event.key === "Enter") {
      links()[0]?.click();
    }
  };

  const onPanelKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = links();
    const active = document.activeElement;
    const index =
      active instanceof HTMLAnchorElement ? items.indexOf(active) : -1;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      items[Math.min(index + 1, items.length - 1)]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (index <= 0) {
        inputRef.current?.focus();
      } else {
        items[index - 1]?.focus();
      }
    } else if (event.key === "Escape") {
      close();
      inputRef.current?.focus();
    }
  };

  const total = data
    ? data.entities.length + data.events.length + data.theses.length
    : 0;
  const showPanel = open && enabled && data !== undefined;

  return (
    <search
      className="relative w-full sm:w-72"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false);
        }
      }}
    >
      <label htmlFor={`${panelId}-input`} className="sr-only">
        Search the ledger
      </label>
      <SearchIcon
        aria-hidden="true"
        className="text-muted-foreground pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2"
      />
      <input
        ref={inputRef}
        id={`${panelId}-input`}
        type="search"
        value={q}
        placeholder="Search"
        autoComplete="off"
        aria-controls={panelId}
        onChange={(event) => {
          setQ(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onInputKey}
        className={cn(
          "border-input placeholder:text-muted-foreground focus-visible:border-ring h-8 w-full border bg-transparent pr-10 pl-7 text-base outline-none md:text-xs",
          isFetching && "animate-pulse"
        )}
      />
      <kbd className="text-muted-foreground pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 border px-1 font-mono text-[10px]">
        /
      </kbd>
      {showPanel ? (
        // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- arrow-key roving between the result links inside
        <div
          ref={panelRef}
          id={panelId}
          onKeyDown={onPanelKey}
          className="border-foreground/30 bg-popover fixed inset-x-4 top-[calc(var(--header-h)+0.25rem)] z-50 max-h-[70vh] overflow-y-auto border shadow-lg sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-1 sm:w-[28rem]"
        >
          {total === 0 ? (
            <p className="font-display text-muted-foreground px-3 py-4 text-sm italic">
              No matches
            </p>
          ) : (
            <ul aria-label="Search results">
              {data.entities.length > 0 ? (
                <Group title="Entities">
                  {data.entities.map((e) => (
                    <li key={e.id}>
                      <Link
                        data-result
                        to="/entities/$id"
                        params={{ id: e.id }}
                        onClick={close}
                        className={resultLink}
                      >
                        <span className="truncate">{e.name}</span>
                        <span className="text-muted-foreground shrink-0 font-mono text-[10px]">
                          {humanize(e.type)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </Group>
              ) : null}
              {data.events.length > 0 ? (
                <Group title="Events">
                  {data.events.map((e) => (
                    <li key={e.id}>
                      <Link
                        data-result
                        to="/events/$id"
                        params={{ id: e.id }}
                        onClick={close}
                        className={resultLink}
                      >
                        <span className="font-display truncate">{e.title}</span>
                        <span className="text-muted-foreground shrink-0 font-mono text-[10px]">
                          {formatEventTime(e.timeStart, e.timePrecision)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </Group>
              ) : null}
              {data.theses.length > 0 ? (
                <Group title="Theses">
                  {data.theses.map((t) => (
                    <li key={t.id}>
                      <Link
                        data-result
                        to="/theses/$id"
                        params={{ id: t.id }}
                        onClick={close}
                        className={resultLink}
                      >
                        <span className="font-display truncate">
                          {t.proposition}
                        </span>
                        <TrustBadge label={t.trustLabel} className="shrink-0" />
                      </Link>
                    </li>
                  ))}
                </Group>
              ) : null}
            </ul>
          )}
        </div>
      ) : null}
    </search>
  );
};

export default SearchBox;
