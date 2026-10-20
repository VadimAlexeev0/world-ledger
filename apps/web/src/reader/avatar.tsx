import { cn } from "@world-ledger/ui/lib/utils";

const initials = (name: string) =>
  name
    .split(/\s+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

/** A Wikidata image when there is one, else initials: a face, flag or logo for every name. */
export const Avatar = ({
  name,
  image,
  size = 28,
  className,
}: {
  name: string;
  image: string | null;
  size?: number;
  className?: string;
}) =>
  image ? (
    <img
      src={image}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      className={cn(
        "bg-rd-inset shrink-0 rounded-full object-cover shadow-[0_0_0_0.5px_var(--rd-hair-2)]",
        className
      )}
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      aria-hidden="true"
      className={cn(
        "bg-rd-inset text-rd-ink-2 inline-flex shrink-0 items-center justify-center rounded-full font-semibold",
        className
      )}
      style={{ width: size, height: size, fontSize: size * 0.36 }}
    >
      {initials(name)}
    </span>
  );
