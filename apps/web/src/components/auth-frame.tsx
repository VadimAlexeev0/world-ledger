import { cn } from "@world-ledger/ui/lib/utils";
import type { ButtonHTMLAttributes, ReactNode } from "react";

// The account screens in the reader's own style (DESIGN.md §6, sign-in): one centred column, the
// reader's type, filled fields and pill buttons. Reading needs no account; these are for the owner
// and the readers the owner invites.

/** The column every account screen sits in: the wordmark, a title, a line under it if needed. */
export const AuthFrame = ({
  title,
  note,
  children,
}: {
  title: string;
  note?: ReactNode;
  children: ReactNode;
}) => (
  <div className="reader bg-rd-bg text-rd-ink min-h-svh">
    <main className="tablet:pt-28 mx-auto w-full max-w-[22rem] px-4 pt-16 pb-16">
      <p className="rd-headline tracking-[-0.02em]">World Ledger</p>
      <h1 className="rd-title-1 mt-10 text-balance">{title}</h1>
      {note && (
        <p className="rd-callout text-rd-ink-2 mt-3 text-pretty">{note}</p>
      )}
      <div className="mt-8">{children}</div>
    </main>
  </div>
);

/** A form library's field errors as the lines a reader sees. */
export const messagesOf = (errors: readonly unknown[]): string[] =>
  errors.flatMap((e) =>
    e &&
    typeof e === "object" &&
    "message" in e &&
    typeof e.message === "string"
      ? [e.message]
      : []
  );

export const FIELD_INPUT =
  "rd-callout rd-focus bg-rd-tile text-rd-ink placeholder:text-rd-ink-3 w-full rounded-xl px-4 py-3 outline-none";

const NO_ERRORS: readonly string[] = [];

/** A labelled field, with what is wrong with it underneath. */
export const AuthField = ({
  label,
  htmlFor,
  errors = NO_ERRORS,
  children,
}: {
  label: string;
  htmlFor: string;
  errors?: readonly string[];
  children: ReactNode;
}) => (
  <div>
    <label
      htmlFor={htmlFor}
      className="rd-footnote text-rd-ink-2 mb-1.5 block font-medium"
    >
      {label}
    </label>
    {children}
    {errors.map((error) => (
      <p key={error} className="rd-footnote text-st-doubtful-text mt-1.5">
        {error}
      </p>
    ))}
  </div>
);

/** The screen's one action: a full-width pill in ink. */
export const PrimaryButton = ({
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button
    type="submit"
    {...props}
    className={cn(
      "rd-press rd-focus rd-callout bg-rd-ink text-rd-bg w-full rounded-full px-5 py-3 font-medium disabled:opacity-60",
      className
    )}
  />
);

/** A way elsewhere: another account screen. */
export const TextButton = ({
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button
    type="button"
    {...props}
    className={cn(
      "rd-footnote rd-focus text-rd-accent rounded hover:underline",
      className
    )}
  />
);
