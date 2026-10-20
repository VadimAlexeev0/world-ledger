import { Link } from "@tanstack/react-router";
import {
  coverageLine,
  disputedLine,
  formatAgo,
} from "@world-ledger/reader/format";
import type { StoryGist } from "@world-ledger/reader/views/story";
import { cn } from "@world-ledger/ui/lib/utils";

import { useNow } from "../data/now";

/** When a story last moved, how widely it is reported, and the disputed count if there is one. */
export const StoryMeta = ({
  story,
  className,
}: {
  story: Pick<StoryGist, "updatedAt" | "strip">;
  className?: string;
}) => {
  const now = useNow();
  const disputed = disputedLine(story.strip);
  return (
    <p
      className={cn(
        "rd-footnote text-rd-ink-3 flex flex-wrap gap-x-1.5",
        className
      )}
    >
      <span>{formatAgo(story.updatedAt, now)}</span>
      <span aria-hidden="true">·</span>
      <span>{coverageLine(story.strip)}</span>
      {disputed && (
        <>
          <span aria-hidden="true">·</span>
          <span className="text-st-disputed-text">{disputed}</span>
        </>
      )}
    </p>
  );
};

/** A story's main topic: a link to the topic where it can be one, plain inside a card's link. */
export const TopicLabel = ({
  story,
  linked = false,
  className,
}: {
  story: Pick<StoryGist, "topics">;
  linked?: boolean;
  className?: string;
}) => {
  const [topic] = story.topics;
  if (!topic) {
    return null;
  }
  return linked ? (
    <Link
      to="/topics/$id"
      params={{ id: topic.id }}
      className={cn(
        "rd-label text-rd-accent rd-focus rounded hover:underline",
        className
      )}
    >
      {topic.name}
    </Link>
  ) : (
    <div className={cn("rd-label text-rd-accent", className)}>{topic.name}</div>
  );
};
