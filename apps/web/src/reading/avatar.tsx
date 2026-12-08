import { cn } from "@world-ledger/ui/lib/utils";
import { useCallback, useState } from "react";

const initials = (name: string) =>
  name
    .split(/\s+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

const Initials = ({
  name,
  size,
  className,
}: {
  name: string;
  size: number;
  className?: string;
}) => (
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

/**
 * A Wikidata image when there is one, else initials: a face, flag or logo for every name. An image
 * that fails to load (Wikimedia refusing, a file renamed) gives way to the initials too, including
 * one that failed while the server-drawn page was still hydrating.
 */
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
}) => {
  const [failed, setFailed] = useState(false);
  const checked = useCallback((img: HTMLImageElement | null) => {
    if (img?.complete && img.naturalWidth === 0) {
      setFailed(true);
    }
  }, []);
  if (!image || failed) {
    return <Initials name={name} size={size} className={className} />;
  }
  return (
    <img
      ref={checked}
      src={image}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn(
        "bg-rd-inset shrink-0 rounded-full object-cover shadow-[0_0_0_0.5px_var(--rd-hair-2)]",
        className
      )}
      style={{ width: size, height: size }}
    />
  );
};
