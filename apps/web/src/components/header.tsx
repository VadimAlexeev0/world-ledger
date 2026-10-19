import { Link } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";
import { useEffect, useRef } from "react";

import { authClient } from "@/lib/auth-client";
import { useFeedConnected } from "@/lib/use-feed";
import { useLedgerStatus } from "@/lib/use-ledger-status";

import SearchBox from "./search-box";
import ThemeToggle from "./theme-toggle";
import UserMenu from "./user-menu";

const navLink =
  "smallcaps px-1 py-1 text-muted-foreground transition-colors hover:text-foreground data-[status=active]:text-foreground data-[status=active]:underline data-[status=active]:decoration-press data-[status=active]:decoration-2 data-[status=active]:underline-offset-[6px]";

// Live means new reports are being processed and reach this page as they land.
const dotState = (connected: boolean, processing: boolean | undefined) => {
  if (!connected) {
    return { label: "Offline: reload to see new updates", live: false };
  }
  if (processing === false) {
    return { label: "Processing is off", live: false };
  }
  return { label: "Live: updates appear as they happen", live: true };
};

const LiveDot = () => {
  const connected = useFeedConnected();
  const status = useLedgerStatus();
  const { label, live } = dotState(connected, status.data?.live);
  return (
    <span className="inline-flex items-center gap-1.5" title={label}>
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 rounded-full",
          live ? "bg-press animate-pulse" : "bg-muted-foreground/40"
        )}
      />
      <span className="sr-only">{label}</span>
    </span>
  );
};

// Sticky headings and popovers sit below the header, whose height changes as its nav wraps.
const useHeaderHeight = () => {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const header = ref.current;
    if (!header) {
      return;
    }
    const observer = new ResizeObserver(([entry]) => {
      const height = entry?.borderBoxSize[0]?.blockSize;
      if (height) {
        document.documentElement.style.setProperty("--header-h", `${height}px`);
      }
    });
    observer.observe(header);
    return () => observer.disconnect();
  }, []);
  return ref;
};

const Header = () => {
  const { data: session } = authClient.useSession();
  const isAdmin = session?.user.role === "admin";
  const ref = useHeaderHeight();

  return (
    <header
      ref={ref}
      className="border-rule bg-background/95 supports-[backdrop-filter]:bg-background/85 sticky top-0 z-40 border-b backdrop-blur"
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2 sm:px-6">
        <Link to="/" className="flex items-baseline gap-2">
          <span className="font-display text-xl font-bold tracking-tight">
            World Ledger
          </span>
          {session ? <LiveDot /> : null}
        </Link>
        {session ? (
          <nav
            aria-label="Primary"
            className="order-3 flex w-full items-center gap-4 sm:order-none sm:w-auto"
          >
            <Link
              to="/"
              className={navLink}
              activeOptions={{ exact: true, includeSearch: false }}
            >
              Stream
            </Link>
            <Link to="/theses" className={navLink}>
              Theses
            </Link>
            <Link to="/topics" className={navLink}>
              Topics
            </Link>
            {isAdmin ? (
              <Link to="/admin" className={navLink}>
                Admin
              </Link>
            ) : null}
          </nav>
        ) : null}
        <div className="ml-auto flex flex-1 items-center justify-end gap-2 sm:flex-none">
          {session ? <SearchBox /> : null}
          <ThemeToggle />
          <UserMenu />
        </div>
      </div>
    </header>
  );
};

export default Header;
