import { Link } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { Ago } from "@/reader/ago";
import { useConsoleStatus, useSetLive } from "@/reader/data/console";
import type { ConsoleStatus } from "@/reader/data/console";
import { NotFoundState, isNotFound } from "@/reader/states";
import { useVisit } from "@/reader/trail";

import { ActivityTab } from "./activity";
import { AnthropicChip } from "./anthropic";
import { count, usd } from "./format";
import { OverviewTab } from "./overview";
import { PlaygroundTab } from "./playground/tab";
import { QualityTab } from "./quality";
import { QueueTab } from "./queue";
import { SourcesTab } from "./sources";
import { budgetTone, captureTone, creditTone } from "./status";
import { CONSOLE_TABS, TAB_NAMES } from "./tabs";
import type { ConsoleTab } from "./tabs";
import { BUTTON, Chip, Meter, PRIMARY } from "./ui";

// The owner's console (DESIGN.md §13): a header that keeps the system's state in view, tabs kept
// in the address, and one job to each tab.

const CLOCK = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});

/** "21:20" on the owner's clock; the server draws it in UTC, the browser corrects it. */
const ClockTime = ({ at }: { at: number }) => (
  <time dateTime={new Date(at).toISOString()} suppressHydrationWarning>
    {CLOCK.format(at)}
  </time>
);

/** Processing, on or off; turning it on asks once more, since it starts spending. */
const LiveControl = ({ live }: { live: ConsoleStatus["live"] }) => {
  const setLive = useSetLive();
  const [asking, setAsking] = useState(false);
  if (live.on) {
    return (
      <div className="flex items-center gap-2">
        <Chip tone="good" label="Processing">
          On
          {live.since && (
            <span className="text-rd-ink-3 font-normal">
              {" "}
              since <Ago at={live.since} />
            </span>
          )}
        </Chip>
        <button
          type="button"
          disabled={setLive.isPending}
          onClick={() => setLive.mutate({ on: false })}
          className={BUTTON}
        >
          Turn off
        </button>
      </div>
    );
  }
  if (asking) {
    return (
      <div className="bg-rd-tile flex flex-wrap items-center gap-2 rounded-xl py-1.5 pr-1.5 pl-3">
        <p className="text-rd-ink max-w-md text-[13px]">
          Readers start on each document captured from now on, and the editors
          follow, within the day’s budget.
        </p>
        <button
          type="button"
          disabled={setLive.isPending}
          onClick={() =>
            setLive.mutate({ on: true }, { onSettled: () => setAsking(false) })
          }
          className={PRIMARY}
        >
          Turn on
        </button>
        <button
          type="button"
          onClick={() => setAsking(false)}
          className={BUTTON}
        >
          Cancel
        </button>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <Chip label="Processing">Off</Chip>
      <button type="button" onClick={() => setAsking(true)} className={BUTTON}>
        Turn on…
      </button>
    </div>
  );
};

const StatusStrip = ({ status }: { status: ConsoleStatus }) => {
  const { budget, credit, capture, followUntil } = status;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <LiveControl live={status.live} />
      {followUntil && (
        <Chip label="Editors follow until">
          <ClockTime at={followUntil} />
        </Chip>
      )}
      <Chip tone={budgetTone(budget)} label="Today">
        <span className="inline-flex items-center gap-2">
          {usd(budget.spent)}
          {budget.cap !== null && (
            <>
              <span className="text-rd-ink-3 font-normal">
                of {usd(budget.cap)}
              </span>
              <span className="w-12">
                <Meter
                  value={budget.spent}
                  max={budget.cap}
                  tone={budgetTone(budget)}
                />
              </span>
            </>
          )}
        </span>
      </Chip>
      <Chip tone={creditTone(credit)} label="OpenRouter">
        {credit ? `${usd(credit.left)} left` : "Unknown"}
      </Chip>
      <AnthropicChip balance={status.anthropic} />
      <Chip tone={captureTone(status)} label="Capture">
        {capture.lastRun ? (
          <>
            <Ago at={capture.lastRun} />
            {capture.failing > 0 && (
              <span className="text-rd-ink-3 font-normal">
                {" "}
                · {capture.failing} failing
              </span>
            )}
          </>
        ) : (
          "Never run"
        )}
      </Chip>
    </div>
  );
};

const TAB_LINK =
  "rd-focus text-rd-ink-2 hover:text-rd-ink -mb-px inline-flex h-10 shrink-0 items-center whitespace-nowrap gap-1.5 rounded-t border-b-2 border-transparent px-1 text-[14px] font-medium";

const Tabs = ({
  active,
  status,
}: {
  active: ConsoleTab;
  status: ConsoleStatus | undefined;
}) => {
  const counts: Partial<Record<ConsoleTab, number>> = {
    queue: status?.waiting,
    quality: status?.proposals,
  };
  const nav = useRef<HTMLElement>(null);
  // On a phone the row scrolls: the open tab is brought into view.
  useEffect(() => {
    nav.current
      ?.querySelector(`[data-tab="${active}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
  return (
    <nav
      ref={nav}
      aria-label="Console"
      className="border-rd-hair -mx-[var(--rd-page-gutter)] overflow-x-auto border-b px-[var(--rd-page-gutter)]"
    >
      <ul className="flex gap-6">
        {CONSOLE_TABS.map((tab) => {
          const n = counts[tab];
          const current = tab === active;
          return (
            <li key={tab}>
              <Link
                to="/console"
                search={tab === "overview" ? {} : { tab }}
                aria-current={current ? "page" : undefined}
                data-tab={tab}
                className={cn(TAB_LINK, current && "border-rd-ink text-rd-ink")}
              >
                {TAB_NAMES[tab]}
                {n !== undefined && n > 0 && (
                  <span className="bg-rd-tile text-rd-ink-2 rounded-full px-1.5 text-[11px] leading-[18px] tabular-nums">
                    {count(n)}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
};

const TAB_BODY: Record<ConsoleTab, (run?: string) => ReactNode> = {
  overview: () => <OverviewTab />,
  queue: () => <QueueTab />,
  sources: () => <SourcesTab />,
  activity: () => <ActivityTab />,
  quality: () => <QualityTab />,
  playground: (run) => <PlaygroundTab {...(run ? { run } : {})} />,
};

/** The console, for the owner; anyone else is refused by the server and told so. */
export const ConsolePage = ({
  tab,
  run,
}: {
  tab: ConsoleTab;
  // A playground run, when the address names one.
  run?: string;
}) => {
  useVisit(
    tab === "overview"
      ? "/console"
      : `/console?tab=${tab}${run ? `&run=${run}` : ""}`,
    "Console"
  );
  const status = useConsoleStatus();
  if (status.error && isNotFound(status.error)) {
    return (
      <div className="rd-page pb-24">
        <NotFoundState title="Not found" sentence="There is no page here." />
      </div>
    );
  }
  return (
    <div className="cs-page pb-24">
      <header className="space-y-4 pt-6">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <h1 className="text-rd-ink text-[20px] font-semibold tracking-[-0.01em]">
            Console
          </h1>
          {status.data ? (
            <StatusStrip status={status.data} />
          ) : (
            <div
              aria-hidden="true"
              className="bg-rd-tile h-8 w-96 max-w-full animate-pulse rounded-full"
            />
          )}
        </div>
        <Tabs active={tab} status={status.data} />
      </header>
      <div className="mt-4">{TAB_BODY[tab](run)}</div>
    </div>
  );
};
