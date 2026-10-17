import { Link } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";
import { XIcon } from "lucide-react";
import type { ReactNode } from "react";

const chip =
  "inline-flex max-w-full items-center gap-1 border border-border px-1.5 py-0.5 text-[11px] leading-tight transition-colors hover:border-foreground/50 hover:bg-muted focus-visible:border-ring";

export const EntityChip = ({
  id,
  name,
  type,
}: {
  id: string;
  name: string;
  type?: string;
}) => (
  <Link to="/entities/$id" params={{ id }} className={chip}>
    <span className="truncate">{name}</span>
    {type ? (
      <span className="text-muted-foreground font-mono text-[10px]">
        {type.replace("_", " ")}
      </span>
    ) : null}
  </Link>
);

export const TopicChip = ({ slug, name }: { slug: string; name: string }) => (
  <Link to="/topics/$slug" params={{ slug }} className={cn(chip, "italic")}>
    <span aria-hidden="true" className="text-muted-foreground not-italic">
      #
    </span>
    {name}
  </Link>
);

/** An active stream filter, removable with its own button. */
export const ActiveFilter = ({
  label,
  value,
  onRemove,
}: {
  label: string;
  value: ReactNode;
  onRemove: () => void;
}) => (
  <span className="border-foreground/40 bg-muted inline-flex items-center gap-1 border py-0.5 pr-0.5 pl-1.5 text-[11px]">
    <span className="smallcaps text-muted-foreground text-[10px]">{label}</span>
    <span>{value}</span>
    <button
      type="button"
      onClick={onRemove}
      className="hover:bg-background inline-flex size-4 items-center justify-center"
      aria-label={`Remove ${label} filter`}
    >
      <XIcon aria-hidden="true" className="size-3" />
    </button>
  </span>
);
