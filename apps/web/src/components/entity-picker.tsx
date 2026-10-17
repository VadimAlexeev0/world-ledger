import { useQuery } from "@tanstack/react-query";
import { Input } from "@world-ledger/ui/components/input";
import { cn } from "@world-ledger/ui/lib/utils";
import { useEffect, useState } from "react";

import { humanize } from "@/lib/format";
import { orpc } from "@/utils/orpc";

const DEBOUNCE_MS = 200;
const MIN_QUERY = 2;

export interface PickedEntity {
  id: string;
  name: string;
  type: string;
}

/** Finds an entity through ledger search; excludes one id (the entity being fixed). */
const EntityPicker = ({
  id,
  excludeId,
  value,
  onChange,
}: {
  id: string;
  excludeId?: string;
  value: PickedEntity | null;
  onChange: (entity: PickedEntity | null) => void;
}) => {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(q.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [q]);
  const { data } = useQuery(
    orpc.ledger.search.queryOptions({
      input: { q: debounced },
      enabled: debounced.length >= MIN_QUERY,
    })
  );
  const options = (data?.entities ?? []).filter((e) => e.id !== excludeId);

  if (value) {
    return (
      <div className="border-foreground/40 flex items-center justify-between gap-2 border px-2 py-1.5 text-xs">
        <span>
          {value.name}{" "}
          <span className="text-muted-foreground font-mono text-[10px]">
            {humanize(value.type)}
          </span>
        </span>
        <button
          type="button"
          onClick={() => onChange(null)}
          className="text-[11px] underline underline-offset-2"
        >
          Change
        </button>
      </div>
    );
  }

  return (
    <div>
      <Input
        id={id}
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search entities"
        autoComplete="off"
      />
      {debounced.length >= MIN_QUERY ? (
        <ul className="mt-1 max-h-48 overflow-y-auto border">
          {options.length === 0 ? (
            <li className="text-muted-foreground px-2 py-1.5 text-xs italic">
              No matches
            </li>
          ) : (
            options.map((option) => (
              <li key={option.id}>
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      id: option.id,
                      name: option.name,
                      type: option.type,
                    })
                  }
                  className={cn(
                    "hover:bg-muted focus-visible:bg-muted flex w-full items-baseline justify-between gap-2 px-2 py-1.5 text-left text-xs"
                  )}
                >
                  <span className="truncate">{option.name}</span>
                  <span className="text-muted-foreground shrink-0 font-mono text-[10px]">
                    {humanize(option.type)}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
};

export default EntityPicker;
