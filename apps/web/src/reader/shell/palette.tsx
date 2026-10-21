import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ftsQuery } from "@world-ledger/reader/search";
import type { RefType } from "@world-ledger/reader/views/base";
import type { SearchHit } from "@world-ledger/reader/views/search";
import { cn } from "@world-ledger/ui/lib/utils";
import {
  ArrowRightIcon,
  FileTextIcon,
  NewspaperIcon,
  QuoteIcon,
  SearchIcon,
  SplitIcon,
  UserRoundIcon,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { orpc } from "@/utils/orpc";

import { useSearchView } from "../data/views";
import { linkProps } from "../peek/links";

const HIT_ICONS: Record<RefType, typeof SearchIcon> = {
  story: NewspaperIcon,
  entity: UserRoundIcon,
  event: FileTextIcon,
  claim: QuoteIcon,
  relation: SplitIcon,
};

const SUGGESTIONS = 5;

type Option = { kind: "hit"; hit: SearchHit } | { kind: "all"; query: string };

const optionKey = (o: Option) =>
  o.kind === "hit" ? `${o.hit.ref.type}${o.hit.ref.id}` : "all";

/** With nothing typed yet, the day's top stories, if home has been read this session. */
const useSuggestions = (): SearchHit[] => {
  const client = useQueryClient();
  const home = client.getQueryData(orpc.reader.home.queryKey());
  return (home?.top ?? []).slice(0, SUGGESTIONS).map((card) => ({
    ref: { type: "story", id: card.id },
    title: card.title,
    subtitle: card.topics[0]?.name ?? "Story",
    image: null,
    standing: null,
    when: { at: card.updatedAt, precision: "day" },
  }));
};

/**
 * ⌘K search (DESIGN.md §4.4): one field, results with kind icons, arrow keys and Enter, and a way
 * to the full results. Opened from the keyboard many times a day, so it appears at once.
 */
export const Palette = ({ onClose }: { onClose: () => void }) => {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const ids = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const searchable = ftsQuery(query) !== null;
  const results = useSearchView(query, false);
  const suggestions = useSuggestions();
  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) {
      el.showModal();
    }
  }, []);

  const hits = searchable
    ? (results.data?.groups.flatMap((g) => g.hits) ?? [])
    : suggestions;
  const options: Option[] = [
    ...hits.map((hit): Option => ({ kind: "hit", hit })),
    ...(searchable && hits.length > 0 ? [{ kind: "all" as const, query }] : []),
  ];
  const go = async (option: Option | undefined) => {
    if (!option) {
      return;
    }
    onClose();
    await (option.kind === "hit"
      ? navigate(linkProps(option.hit.ref))
      : navigate({ to: "/search", search: { q: option.query } }));
  };
  const handleKey = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(options.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      await go(options[active]);
    }
  };
  // The active option stays in view as the arrow keys move it.
  useEffect(() => {
    document
      .querySelector(`#${CSS.escape(`${ids}-option-${active}`)}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [ids, active]);
  const listId = `${ids}-list`;
  const optionId = (i: number) => `${ids}-option-${i}`;
  const noResults =
    searchable && results.data !== undefined && hits.length === 0;

  return (
    // A click on the backdrop lands on the dialog itself; Escape closes it natively.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events -- backdrop click mirrors Escape
    <dialog
      ref={dialog}
      aria-label="Search the ledger"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="reader rd-palette rounded-rd-palette mx-auto mt-[12vh] max-h-[76vh] w-[min(var(--rd-palette-width),calc(100vw-2rem))] overflow-y-auto overscroll-contain p-0"
    >
      {/* One scroll region with the field in it, so it is reachable from the keyboard; the field
          stays in view while the results scroll under it. */}
      <div className="bg-rd-bg sticky top-0 z-10 flex items-center gap-3 px-5">
        <SearchIcon
          className="text-rd-ink-3 size-5 shrink-0"
          aria-hidden="true"
        />
        <input
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the palette exists to be typed into
          autoFocus
          role="combobox"
          aria-label="Search stories, people, places and claims"
          aria-expanded={options.length > 0}
          aria-controls={listId}
          aria-activedescendant={options[active] ? optionId(active) : undefined}
          aria-autocomplete="list"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={handleKey}
          placeholder="Search"
          className="placeholder:text-rd-ink-3 rd-title-3 h-16 min-w-0 flex-1 bg-transparent font-normal outline-none"
        />
      </div>
      {(options.length > 0 || noResults) && (
        <div className="border-rd-hair border-t p-2">
          {!searchable && (
            <div className="rd-footnote text-rd-ink-3 px-3 pt-2 pb-1 font-medium">
              Top stories
            </div>
          )}
          {/* A combobox's popup is an ARIA listbox: <select> and <datalist> cannot hold these rows,
              and the combobox input carries the keys (aria-activedescendant). */}
          <ul
            id={listId}
            // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-to-interactive-role, jsx-a11y/prefer-tag-over-role -- combobox popup
            role="listbox"
            aria-label="Results"
          >
            {options.map((option, i) => {
              const Icon =
                option.kind === "hit"
                  ? HIT_ICONS[option.hit.ref.type]
                  : ArrowRightIcon;
              return (
                // oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- keys go through the combobox input
                <li
                  key={optionKey(option)}
                  id={optionId(i)}
                  // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-to-interactive-role, jsx-a11y/prefer-tag-over-role -- combobox option
                  role="option"
                  aria-selected={i === active}
                  onPointerEnter={() => setActive(i)}
                  onClick={() => go(option)}
                  className={cn(
                    "flex cursor-pointer scroll-mt-18 items-center gap-3 rounded-xl px-3 py-2.5",
                    i === active && "bg-rd-tile"
                  )}
                >
                  <Icon
                    className="text-rd-ink-3 size-4 shrink-0"
                    aria-hidden="true"
                  />
                  {option.kind === "hit" ? (
                    // Side by side where there is room; on a phone the subtitle goes under.
                    <span className="tablet:flex tablet:items-center tablet:gap-3 min-w-0 flex-1">
                      <span className="rd-callout text-rd-ink tablet:flex-1 line-clamp-1">
                        {option.hit.title}
                      </span>
                      <span className="rd-footnote text-rd-ink-3 tablet:max-w-48 tablet:shrink-0 line-clamp-1">
                        {option.hit.subtitle}
                      </span>
                    </span>
                  ) : (
                    <span className="rd-callout text-rd-accent flex-1">
                      All results for “{option.query}”
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {noResults && (
            <p className="rd-callout text-rd-ink-3 px-3 py-8 text-center">
              Nothing in the ledger matches.
            </p>
          )}
        </div>
      )}
    </dialog>
  );
};
