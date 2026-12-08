import { createFileRoute, redirect } from "@tanstack/react-router";

// The reader was previewed at /next; its old addresses lead to the same pages at /.
export const Route = createFileRoute("/_reader/next/$")({
  beforeLoad: ({ params, location }) => {
    throw redirect({
      href: `/${params._splat ?? ""}${location.searchStr}${location.hash ? `#${location.hash}` : ""}`,
    });
  },
});
