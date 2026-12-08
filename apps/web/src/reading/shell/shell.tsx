import { Link, useRouterState } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";
import { ChevronLeftIcon, MoonIcon, SearchIcon, SunIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { useDark } from "@/lib/use-dark";

import { useIsOwner } from "../data/console";
import { PeekContent } from "../peek/content";
import { PeekProvider } from "../peek/peek";
import type { PeekTarget } from "../peek/peek";
import { useTrail } from "../trail";
import { WhySheetHost } from "../why/why-sheet";
import { Palette } from "./palette";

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

/** Light or dark, as the reader chooses; both are designed (DESIGN.md §2.1). */
const ThemeToggle = () => {
  const [dark, setDark] = useDark();
  return (
    <button
      type="button"
      onClick={() => setDark(!dark)}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      className="rd-press rd-focus text-rd-ink-2 hover:bg-rd-tile hover:text-rd-ink flex size-8 shrink-0 items-center justify-center rounded-full transition-colors"
    >
      <SunIcon aria-hidden="true" className="hidden size-4 dark:block" />
      <MoonIcon aria-hidden="true" className="size-4 dark:hidden" />
    </button>
  );
};

const renderPeek = (target: PeekTarget) => <PeekContent target={target} />;

const NAV_LINK =
  "rd-footnote text-rd-ink-2 hover:text-rd-ink data-[status=active]:text-rd-ink rd-focus rounded-full px-1 py-1 transition-colors";

/** The reader's frame: the glass bar with the wordmark, Today, Graph, search and theme. */
export const ReaderShell = ({ children }: { children: ReactNode }) => {
  const [searching, setSearching] = useState(false);
  const owner = useIsOwner();
  // The console runs wider than the reading column (DESIGN.md §13.1); the bar follows it.
  const wide = useRouterState({
    select: (state) => state.location.pathname.startsWith("/console"),
  });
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
          <div
            className={cn(
              wide ? "cs-page" : "rd-page",
              "tablet:gap-7 flex h-12 items-center gap-4"
            )}
          >
            <Link
              to="/"
              className="rd-focus rd-headline shrink-0 rounded tracking-[-0.02em]"
            >
              World Ledger
            </Link>
            <nav
              aria-label="Reader"
              className="tablet:gap-5 flex items-center gap-3"
            >
              <Link to="/" activeOptions={{ exact: true }} className={NAV_LINK}>
                Today
              </Link>
              <Link to="/graph" className={NAV_LINK}>
                Graph
              </Link>
              {owner && (
                <Link to="/console" className={NAV_LINK}>
                  Console
                </Link>
              )}
            </nav>
            <button
              type="button"
              onClick={() => setSearching(true)}
              aria-keyshortcuts="Meta+K Control+K"
              className="rd-press rd-focus bg-rd-tile text-rd-ink-3 hover:bg-rd-tile-hover rd-footnote tablet:w-56 tablet:justify-start tablet:px-3 ml-auto flex h-8 w-8 items-center justify-center gap-2 rounded-full"
            >
              <SearchIcon className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="tablet:not-sr-only sr-only">Search</span>
              <kbd
                aria-hidden="true"
                className="tablet:inline ml-auto hidden font-sans tracking-normal"
              >
                ⌘K
              </kbd>
            </button>
            <ThemeToggle />
          </div>
        </header>
        <main id="reader-main">{children}</main>
      </div>
      {searching && <Palette onClose={() => setSearching(false)} />}
      <WhySheetHost />
    </PeekProvider>
  );
};
