import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";

import EmptyState, { ErrorState } from "@/components/empty-state";
import EventCard from "@/components/event-card";
import { Page, PageHeader } from "@/components/page";
import { ListSkeleton } from "@/components/skeletons";
import { orpc } from "@/utils/orpc";

const TopicPage = () => {
  const { slug } = Route.useParams();
  const query = useQuery(orpc.ledger.topic.queryOptions({ input: { slug } }));
  if (query.isError) {
    return (
      <Page>
        <ErrorState error={query.error} name="Topic" />
      </Page>
    );
  }
  return (
    <Page width="narrow">
      <PageHeader
        kicker="Topic"
        title={query.data?.topic.name ?? slug}
        actions={
          query.data ? (
            <Button
              variant="outline"
              size="sm"
              render={<Link to="/" search={{ topic: query.data.topic.id }} />}
            >
              In stream
            </Button>
          ) : null
        }
      />
      {query.isPending ? <ListSkeleton /> : null}
      {query.data?.events.length === 0 ? (
        <EmptyState title="No events" />
      ) : null}
      <ol className="divide-y">
        {query.data?.events.map((event) => (
          <li key={event.id} className="py-4">
            <EventCard event={event} headingLevel="h2" />
          </li>
        ))}
      </ol>
    </Page>
  );
};

export const Route = createFileRoute("/_auth/topics/$slug")({
  component: TopicPage,
});
