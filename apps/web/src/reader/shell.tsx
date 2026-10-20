import { Link, useNavigate } from "@tanstack/react-router";
import type { RefType, SearchHit } from "@world-ledger/reader/views";
import { cn } from "@world-ledger/ui/lib/utils";
import {
  ChevronLeftIcon,
  FileTextIcon,
  NewspaperIcon,
  QuoteIcon,
  SearchIcon,
  UserRoundIcon,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

import ThemeToggle from "@/components/theme-toggle";

import { reader } from "./data";
import { PeekProvider, linkProps } from "./peek";
import type { PeekTarget } from "./peek";
import { PeekContent } from "./peek-content";
import { useTrail } from "./trail";

const HIT_ICONS: Record<RefType, typeof SearchIcon> = {
  story: NewspaperIcon,
  entity: UserRoundIcon,
  event: FileTextIcon,
  claim: QuoteIcon,
};

// Opened from the keyboard many times a day, so it appears at once, without animation.
const Palette = ({ onClose }: { onClose: () => void }) => {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const hits = useMemo(() => reader.search(query), [query]);
  useEffect(() => input.current?.focus(), []);
  const go = async (hit: SearchHit | undefined) => {
    if (hit) {
      onClose();
      await navigate(linkProps(hit.ref));
    }
  };
  const handleKey = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(hits.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      await go(hits[active]);
    } else if (e.key === "Escape") {
      onClose();
    }
  };
  const empty = query.trim().length < 2;
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/20 pt-[16vh]"
      onPointerDown={onClose}
    >
      <dialog
        open
        aria-label="Search the ledger"
        className="reader static w-full max-w-[38rem] overflow-hidden rounded-[1.25rem] p-0 shadow-[var(--rd-shadow)]"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <label htmlFor={inputId} className="flex items-center gap-3 px-5">
          <SearchIcon className="text-rd-ink-3 size-5" aria-hidden="true" />
          <span className="sr-only">
            Search stories, people, places and claims
          </span>
          <input
            ref={input}
            id={inputId}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={handleKey}
            placeholder="Search"
            className="placeholder:text-rd-ink-3 h-16 flex-1 bg-transparent text-[1.375rem] tracking-[-0.02em] outline-none"
          />
        </label>
        <ul
          className={cn(
            "border-rd-hair max-h-[50vh] overflow-y-auto border-t p-2",
            empty && "hidden"
          )}
        >
          {hits.map((hit, i) => {
            const Icon = HIT_ICONS[hit.ref.type];
            return (
              <li key={`${hit.ref.type}${hit.ref.id}`}>
                <button
                  type="button"
                  onPointerEnter={() => setActive(i)}
                  onClick={() => go(hit)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left",
                    i === active && "bg-rd-tile"
                  )}
                >
                  <Icon
                    className="text-rd-ink-3 size-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="rd-callout text-rd-ink line-clamp-1 flex-1">
                    {hit.title}
                  </span>
                  <span className="rd-footnote text-rd-ink-3 line-clamp-1 max-w-48 shrink-0">
                    {hit.subtitle}
                  </span>
                </button>
              </li>
            );
          })}
          {hits.length === 0 && (
            <li className="rd-callout text-rd-ink-3 px-3 py-8 text-center">
              Nothing in the ledger matches.
            </li>
          )}
        </ul>
      </dialog>
    </div>
  );
};

/** One step back along the reader's trail, named for where it leads. */
export const BackLink = ({ className }: { className?: string }) => {
  const trail = useTrail();
  const previous = trail.at(-2);
  if (!previous) {
    return null;
  }
  return (
    <a
      href={previous.href}
      className={cn(
        "rd-footnote text-rd-accent rd-focus inline-flex max-w-full items-center gap-0.5 hover:underline",
        className
      )}
    >
      <ChevronLeftIcon className="size-4 shrink-0" aria-hidden="true" />
      <span className="truncate">{previous.title}</span>
    </a>
  );
};

const renderPeek = (target: PeekTarget) => <PeekContent target={target} />;

const NAV_LINK =
  "rd-footnote text-rd-ink-2 hover:text-rd-ink data-[status=active]:text-rd-ink rounded-full px-1 py-1 transition-colors";

export const ReaderShell = ({ children }: { children: ReactNode }) => {
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearching((v) => !v);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);
  return (
    <PeekProvider render={renderPeek}>
      <div className="reader min-h-svh">
        <header className="rd-glass border-rd-hair sticky top-0 z-40 border-b">
          <div className="mx-auto flex h-12 max-w-[70rem] items-center gap-7 px-6">
            <Link
              to="/next"
              className="rd-focus text-[1.0625rem] font-semibold tracking-[-0.02em]"
            >
              World Ledger
            </Link>
            <nav className="flex items-center gap-5">
              <Link
                to="/next"
                activeOptions={{ exact: true }}
                className={NAV_LINK}
              >
                Today
              </Link>
              <Link
                to="/next/graph"
                search={{ center: undefined }}
                className={NAV_LINK}
              >
                Graph
              </Link>
            </nav>
            <button
              type="button"
              onClick={() => setSearching(true)}
              className="rd-press rd-focus bg-rd-tile text-rd-ink-3 hover:bg-rd-tile-hover rd-footnote ml-auto flex h-8 w-56 items-center gap-2 rounded-full px-3"
            >
              <SearchIcon className="size-3.5" aria-hidden="true" />
              Search
              <kbd className="ml-auto font-sans text-[0.6875rem] tracking-normal">
                ⌘K
              </kbd>
            </button>
            <ThemeToggle />
          </div>
        </header>
        <main id="main">{children}</main>
        <footer className="rd-footnote text-rd-ink-3 mx-auto max-w-[70rem] px-6 pt-24 pb-12">
          Preview built on records captured from canary.
        </footer>
      </div>
      {searching && <Palette onClose={() => setSearching(false)} />}
    </PeekProvider>
  );
};
