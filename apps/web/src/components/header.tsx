import { Link } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";

import { authClient } from "@/lib/auth-client";
import { useFeedConnected } from "@/lib/use-feed";

import SearchBox from "./search-box";
import ThemeToggle from "./theme-toggle";
import UserMenu from "./user-menu";

const navLink =
  "smallcaps px-1 py-1 text-muted-foreground transition-colors hover:text-foreground data-[status=active]:text-foreground data-[status=active]:underline data-[status=active]:decoration-press data-[status=active]:decoration-2 data-[status=active]:underline-offset-[6px]";

const LiveDot = () => {
  const connected = useFeedConnected();
  return (
    <span
      className="inline-flex items-center gap-1.5"
      title={connected ? "Live" : "Offline"}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 rounded-full",
          connected ? "bg-press animate-pulse" : "bg-muted-foreground/40"
        )}
      />
      <span className="sr-only">{connected ? "Live" : "Offline"}</span>
    </span>
  );
};

const Header = () => {
  const { data: session } = authClient.useSession();
  const isAdmin = session?.user.role === "admin";

  return (
    <header className="border-rule bg-background/95 supports-[backdrop-filter]:bg-background/85 sticky top-0 z-40 border-b backdrop-blur">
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
