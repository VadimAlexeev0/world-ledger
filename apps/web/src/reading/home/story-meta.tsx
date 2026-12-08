import { Link } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";
import { coverageLine, disputedLine } from "@world-ledger/views/format";
import type { StoryGist } from "@world-ledger/views/views/story";

import { Ago } from "../ago";

/** When a story last moved, how widely it is reported, and the disputed count if there is one. */
export const StoryMeta = ({
  story,
  className,
}: {
  story: Pick<StoryGist, "updatedAt" | "strip">;
  className?: string;
}) => {
  const disputed = disputedLine(story.strip);
  return (
    <p
      className={cn(
        "rd-footnote text-rd-ink-3 flex flex-wrap gap-x-1.5",
        className
      )}
    >
      <Ago at={story.updatedAt} />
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
  besides,
  className,
}: {
  story: Pick<StoryGist, "topics">;
  linked?: boolean;
  // A topic the page already names: on a topic's own page its cards name another or none.
  besides?: string;
  className?: string;
}) => {
  const topic = story.topics.find((t) => t.id !== besides);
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
