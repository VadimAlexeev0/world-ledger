import type { ClaimView } from "@world-ledger/reader/views/base";
import type { ReactNode } from "react";

import { ClaimMeta, Eyebrow } from "../detail";
import { SkeletonLines } from "../states";

// Every peek has the same parts: an eyebrow, a title, rows divided by hairlines, a footer.

export const SHOWN_CLAIMS = 3;

export const Head = ({
  eyebrow,
  title,
  sub,
  face,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  face?: ReactNode;
}) => (
  <header className="flex items-start gap-3">
    {face}
    <div className="min-w-0 flex-1">
      {eyebrow && <Eyebrow className="mb-1">{eyebrow}</Eyebrow>}
      <div className="rd-headline text-rd-ink">{title}</div>
      {sub && (
        <p className="rd-footnote text-rd-ink-2 mt-1 line-clamp-2">{sub}</p>
      )}
    </div>
  </header>
);

export const PeekRows = ({ children }: { children: ReactNode }) => (
  <ul className="divide-rd-hair border-rd-hair mt-4 divide-y border-y">
    {children}
  </ul>
);

export const Foot = ({ children }: { children: ReactNode }) => (
  <footer className="rd-footnote text-rd-ink-3 flex items-center gap-1.5 pt-3">
    {children}
  </footer>
);

export const ClaimRows = ({
  claims,
  more,
  where = "in the story",
}: {
  claims: ClaimView[];
  more: number;
  where?: string;
}) => (
  <PeekRows>
    {claims.map((c) => (
      <li key={c.id} className="py-3">
        <p className="rd-callout text-rd-ink line-clamp-3">{c.proposition}</p>
        <ClaimMeta claim={c} className="mt-1" />
      </li>
    ))}
    {more > 0 && (
      <li className="rd-footnote text-rd-ink-3 py-3">
        {more} more {more === 1 ? "claim" : "claims"} {where}
      </li>
    )}
  </PeekRows>
);

/** A peek whose record is still on its way: its parts as flat bars. */
export const PeekSkeleton = () => (
  <div aria-busy="true">
    <output className="sr-only">Loading the preview</output>
    <SkeletonLines lines={1} last="35%" className="rd-footnote" />
    <SkeletonLines lines={2} className="rd-headline mt-2" />
    <SkeletonLines lines={3} className="rd-callout mt-5" />
  </div>
);
