import { fixtureReader } from "@world-ledger/reader/fixtures/reader";
import type { Ref } from "@world-ledger/reader/views";

// The reader preview runs on fixtures captured from canary; the API will serve the same views.
export const reader = fixtureReader;

/** Where a reference leads: its own page, or its anchor on the story page that holds it. */
export const hrefOf = (ref: Ref): string => {
  switch (ref.type) {
    case "entity": {
      return `/next/entities/${ref.id}`;
    }
    case "story": {
      return `/next/stories/${ref.id}`;
    }
    case "event": {
      const storyId = reader.storyOfEvent(ref.id);
      return storyId ? `/next/stories/${storyId}#${ref.id}` : "/next";
    }
    case "claim": {
      const claim = reader.claim(ref.id);
      return claim
        ? `/next/stories/${claim.storyId}#${claim.eventId}`
        : "/next";
    }
    default: {
      return "/next";
    }
  }
};
