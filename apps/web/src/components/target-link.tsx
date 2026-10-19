import { Link } from "@tanstack/react-router";

type TargetType = "event" | "claim" | "thesis" | "entity" | "document";

const idClass = "font-mono text-[11px] underline-offset-2 hover:underline";
const titleClass = "text-sm underline-offset-2 hover:underline";

/** Links a marker or correction target to its page, by its title when one is known. */
const TargetLink = ({
  type,
  id,
  title,
}: {
  type: TargetType;
  id: string;
  title?: string;
}) => {
  const label = title ?? `${type} ${id}`;
  const linkClass = title ? titleClass : idClass;
  switch (type) {
    case "event": {
      return (
        <Link to="/events/$id" params={{ id }} className={linkClass}>
          {label}
        </Link>
      );
    }
    case "claim": {
      return (
        <Link to="/claims/$id" params={{ id }} className={linkClass}>
          {label}
        </Link>
      );
    }
    case "thesis": {
      return (
        <Link to="/theses/$id" params={{ id }} className={linkClass}>
          {label}
        </Link>
      );
    }
    case "entity": {
      return (
        <Link to="/entities/$id" params={{ id }} className={linkClass}>
          {label}
        </Link>
      );
    }
    default: {
      return (
        <Link to="/admin/documents/$id" params={{ id }} className={linkClass}>
          {label}
        </Link>
      );
    }
  }
};

export default TargetLink;

const prefixes: [string, TargetType][] = [
  ["ev_", "event"],
  ["cl_", "claim"],
  ["th_", "thesis"],
  ["ent_", "entity"],
];

/** LLM call refs are ledger ids (prefixed) or document ids (bare UUIDs). */
export const RefLink = ({ refId }: { refId: string }) => {
  const type =
    prefixes.find(([prefix]) => refId.startsWith(prefix))?.[1] ?? "document";
  return <TargetLink type={type} id={refId} />;
};
