import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { NewPasswordForm } from "@/components/password-reset-forms";

// Better Auth redirects here with ?token=… or, for a bad or expired link, ?error=INVALID_TOKEN.
const searchSchema = z.object({
  token: z.string().optional(),
  error: z.string().optional(),
});

const RouteComponent = () => {
  const { token, error } = Route.useSearch();
  return <NewPasswordForm token={error ? undefined : token} />;
};

export const Route = createFileRoute("/reset-password")({
  validateSearch: searchSchema,
  component: RouteComponent,
});
