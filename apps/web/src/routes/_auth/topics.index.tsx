import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";

import EmptyState from "@/components/empty-state";
import { Mono, Page, PageHeader } from "@/components/page";
import { ListSkeleton } from "@/components/skeletons";
import { formatRelative, plural } from "@/lib/format";
import { orpc } from "@/utils/orpc";

const TopicsPage = () => {
  const topics = useQuery(orpc.ledger.topics.queryOptions());
  return (
    <Page width="narrow">
      <PageHeader
        title="Topics"
        meta={
          <p className="text-muted-foreground max-w-prose text-sm">
            Ongoing subjects, each a briefing: its latest developments, a
            timeline, the parties involved and which blocs cover it.
          </p>
        }
      />
      {topics.isPending ? <ListSkeleton /> : null}
      {topics.isError ? <EmptyState title="Topics unavailable" /> : null}
      {topics.data?.length === 0 ? <EmptyState title="No topics yet" /> : null}
      <ul className="grid gap-x-8 sm:grid-cols-2">
        {topics.data?.map((topic) => (
          <li
            key={topic.id}
            className="flex items-baseline justify-between gap-4 border-b py-3"
          >
            <Link
              to="/topics/$slug"
              params={{ slug: topic.slug }}
              className="font-display text-lg hover:underline"
            >
              {topic.name}
            </Link>
            <Mono>
              {plural(topic.events, "event")}
              {topic.lastMaterialAt
                ? ` · ${formatRelative(new Date(topic.lastMaterialAt))}`
                : ""}
            </Mono>
          </li>
        ))}
      </ul>
    </Page>
  );
};

export const Route = createFileRoute("/_auth/topics/")({
  component: TopicsPage,
});
