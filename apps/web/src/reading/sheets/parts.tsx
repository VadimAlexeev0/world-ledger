import type { ReactNode } from "react";

// The pieces every sheet's detail is built from (DESIGN.md §4.3).

/** What a block says in full: its title, a line of context, and the rows. */
export interface Detail {
  title: string;
  note?: string;
  body: ReactNode;
  // Rows that carry standing glyphs end with the key to them.
  keyed: boolean;
}

export const NAME_LINK = "rd-focus rounded hover:underline";

/** A row's lead: what the row is, with a line under it. */
export const Lead = ({
  children,
  sub,
}: {
  children: ReactNode;
  sub?: ReactNode;
}) => (
  <>
    <div className="rd-headline text-rd-ink">{children}</div>
    {sub && <div className="rd-footnote text-rd-ink-3 mt-0.5">{sub}</div>}
  </>
);

/** A row's lead as a headline number or a calendar leaf. */
export const BigLead = ({ big, small }: { big: string; small: string }) => (
  <>
    <div className="rd-figure text-rd-ink text-figure-s">{big}</div>
    <div className="rd-footnote text-rd-ink-3 mt-1">{small}</div>
  </>
);

/** The visual of a block at full size, above its rows. */
export const Visual = ({ children }: { children: ReactNode }) => (
  <div className="rd-tile tablet:h-[28rem] relative h-[22rem]">{children}</div>
);
