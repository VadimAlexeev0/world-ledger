import type { Ref } from "@world-ledger/reader/views/base";

/**
 * Where a reference leads: its own page, or its anchor on the story page that holds it. A
 * relation opens the graph around its subject, focused on it.
 */
export const linkProps = (ref: Ref) => {
  switch (ref.type) {
    case "entity": {
      return { to: "/entities/$id", params: { id: ref.id } } as const;
    }
    case "story": {
      return { to: "/stories/$id", params: { id: ref.id } } as const;
    }
    case "event": {
      return {
        to: "/stories/$id",
        params: { id: ref.storyId },
        hash: ref.id,
      } as const;
    }
    case "claim": {
      return {
        to: "/stories/$id",
        params: { id: ref.storyId },
        hash: ref.eventId,
      } as const;
    }
    default: {
      return {
        to: "/graph",
        search: { center: ref.subjectId, relation: ref.id },
      } as const;
    }
  }
};

const OPEN_LABELS = {
  entity: "Open the page",
  story: "Open the story",
  event: "Open in the story",
  claim: "Open in the story",
  relation: "Open in the graph",
} as const satisfies Record<Ref["type"], string>;

/** The words on the button that goes on from a peek to where its record lives. */
export const openLabel = (ref: Ref): string => OPEN_LABELS[ref.type];
