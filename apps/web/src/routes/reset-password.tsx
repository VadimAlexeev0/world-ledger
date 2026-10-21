import { createFileRoute } from "@tanstack/react-router";

import { NewPasswordForm } from "@/components/password-reset-forms";
import { optionalText } from "@/lib/search-params";

// Better Auth redirects here with ?token=… or, for a bad or expired link, ?error=INVALID_TOKEN.

const RouteComponent = () => {
  const { token, error } = Route.useSearch();
  return <NewPasswordForm token={error ? undefined : token} />;
};

export const Route = createFileRoute("/reset-password")({
  validateSearch: (
    search: Record<string, unknown>
  ): { token?: string; error?: string } => ({
    token: optionalText(search.token),
    error: optionalText(search.error),
  }),
  component: RouteComponent,
});
