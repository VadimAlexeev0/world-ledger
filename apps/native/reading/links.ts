import type { Ref } from "@world-ledger/views/views/base";
import type { Href } from "expo-router";

/**
 * Where a reference leads (as on the web, apps/web/src/reading/peek/links.ts): its own screen, or
 * the story that holds it, scrolled to its event. A relation opens the graph around its subject.
 */
export const hrefOf = (ref: Ref): Href => {
  switch (ref.type) {
    case "entity": {
      return { pathname: "/entities/[id]", params: { id: ref.id } };
    }
    case "story": {
      return { pathname: "/stories/[id]", params: { id: ref.id } };
    }
    case "event": {
      return {
        pathname: "/stories/[id]",
        params: { id: ref.storyId, event: ref.id },
      };
    }
    case "claim": {
      return {
        pathname: "/stories/[id]",
        params: { id: ref.storyId, event: ref.eventId },
      };
    }
    default: {
      return { pathname: "/graph", params: { center: ref.subjectId } };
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

export const openLabel = (ref: Ref): string => OPEN_LABELS[ref.type];

export const storyHref = (id: string): Href => ({
  pathname: "/stories/[id]",
  params: { id },
});

export const entityHref = (id: string): Href => ({
  pathname: "/entities/[id]",
  params: { id },
});

export const topicHref = (id: string): Href => ({
  pathname: "/topics/[id]",
  params: { id },
});
