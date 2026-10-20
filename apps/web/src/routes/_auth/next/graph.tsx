import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { standingNames, standings } from "@world-ledger/reader/standing";
import type { Standing } from "@world-ledger/reader/standing";
import { cn } from "@world-ledger/ui/lib/utils";
import { useMemo, useState } from "react";
import { z } from "zod";

import { Avatar } from "@/reader/avatar";
import { reader } from "@/reader/data";
import { relationName } from "@/reader/format";
import { StandingGlyph } from "@/reader/marks";
import { RefLink } from "@/reader/peek";
import { Network } from "@/reader/tiles/network";
import { useVisit } from "@/reader/trail";

const DEFAULT_CENTER = "ent_0mve8zczvee4ec02174";
const STEPS = [1, 2, 3] as const;

const Graph = () => {
  const { center = DEFAULT_CENTER } = Route.useSearch();
  const navigate = useNavigate();
  const [shown, setShown] = useState<Set<Standing>>(new Set(standings));
  const [depth, setDepth] = useState(2);
  const graph = useMemo(() => reader.graph(center, depth), [center, depth]);
  const edges = useMemo(
    () => graph.edges.filter((e) => shown.has(e.standing)),
    [graph, shown]
  );
  const chip = reader.chip(center);
  const peek = reader.peek({ type: "entity", id: center });
  const line = peek?.type === "entity" ? peek.line : null;
  const own = edges.filter(
    (e) => e.subject.id === center || e.object.id === center
  );
  useVisit(`/next/graph?center=${center}`, `Graph: ${chip?.name ?? "web"}`);

  const toggle = (s: Standing) =>
    setShown((current) => {
      const next = new Set(current);
      if (next.has(s)) {
        next.delete(s);
      } else {
        next.add(s);
      }
      return next;
    });

  const recentre = async (id: string) => {
    await navigate({ to: "/next/graph", search: { center: id } });
  };

  // The centre is plain; any other party is a way to recentre on it.
  const name = (id: string, label: string) =>
    id === center ? (
      <span className="text-rd-ink-2">{label}</span>
    ) : (
      <button
        type="button"
        onClick={() => recentre(id)}
        className="text-rd-ink rd-focus rounded font-medium hover:underline"
      >
        {label}
      </button>
    );

  return (
    <div className="relative h-[calc(100svh-3rem)] overflow-hidden">
      <div className="bg-rd-tile absolute inset-0 [--rd-tile:var(--rd-bg)]">
        <Network
          nodes={graph.nodes}
          edges={edges}
          center={center}
          avatar={40}
          onSelect={recentre}
          insets={{ top: 96, right: 96, bottom: 96, left: 440 }}
        />
      </div>
      <aside className="rd-glass absolute top-4 bottom-4 left-4 flex w-[22rem] flex-col overflow-hidden rounded-[22px] shadow-[var(--rd-shadow)]">
        <div className="p-6">
          {chip && (
            <div className="flex items-center gap-4">
              <Avatar name={chip.name} image={chip.image} size={56} />
              <div className="min-w-0">
                <RefLink
                  target={{ type: "entity", id: center }}
                  plain
                  className="rd-title-3 hover:underline"
                >
                  {chip.name}
                </RefLink>
                {line && (
                  <p className="rd-footnote text-rd-ink-2 line-clamp-2 first-letter:uppercase">
                    {line}
                  </p>
                )}
              </div>
            </div>
          )}
          <div className="mt-6">
            <div className="rd-label text-rd-ink-3 mb-2">Reach</div>
            <fieldset className="bg-rd-inset grid grid-cols-3 rounded-full p-0.5">
              <legend className="sr-only">Steps out from the centre</legend>
              {STEPS.map((d) => (
                <label
                  key={d}
                  className={cn(
                    "rd-footnote cursor-pointer rounded-full py-1.5 text-center font-medium transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--rd-accent)]",
                    depth === d
                      ? "bg-rd-bg text-rd-ink shadow-sm"
                      : "text-rd-ink-2"
                  )}
                >
                  <input
                    type="radio"
                    name="reach"
                    value={d}
                    checked={depth === d}
                    onChange={() => setDepth(d)}
                    className="sr-only"
                  />
                  {d} {d === 1 ? "step" : "steps"}
                </label>
              ))}
            </fieldset>
          </div>
          <fieldset className="mt-5">
            <legend className="rd-label text-rd-ink-3 mb-2">Show</legend>
            <div className="flex flex-wrap gap-1.5">
              {standings.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={shown.has(s)}
                  onClick={() => toggle(s)}
                  className={cn(
                    "rd-footnote rd-focus inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 transition-colors",
                    shown.has(s)
                      ? "bg-rd-bg text-rd-ink shadow-[0_0_0_0.5px_var(--rd-hair-2)]"
                      : "text-rd-ink-3"
                  )}
                >
                  <StandingGlyph standing={s} size={8} />
                  {standingNames[s]}
                </button>
              ))}
            </div>
          </fieldset>
        </div>
        <div className="border-rd-hair min-h-0 flex-1 overflow-y-auto border-t px-6 py-4">
          <div className="rd-label text-rd-ink-3 mb-2">
            {own.length} {own.length === 1 ? "relation" : "relations"}
          </div>
          <ul className="space-y-2.5">
            {own.map((r) => (
              <li
                key={r.id}
                className="rd-footnote grid grid-cols-[0.75rem_1fr] items-baseline gap-x-2"
              >
                <StandingGlyph standing={r.standing} size={8} />
                <span>
                  {name(r.subject.id, r.subject.name)}{" "}
                  <span className="text-rd-ink-3">{relationName(r.type)}</span>{" "}
                  {name(r.object.id, r.object.name)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
};

export const Route = createFileRoute("/_auth/next/graph")({
  validateSearch: z.object({ center: z.string().optional() }),
  component: Graph,
});
