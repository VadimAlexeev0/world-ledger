import { Link } from "@tanstack/react-router";

// Shown for an address the app has no page for (DESIGN.md §8).
const NotFound = () => (
  <main className="mx-auto flex min-h-[60svh] max-w-md flex-col items-center justify-center px-6 text-center">
    <h1 className="text-2xl font-semibold tracking-tight">Not found</h1>
    <p className="text-muted-foreground mt-2">
      There is no page at this address.
    </p>
    <Link to="/" className="mt-6 underline-offset-4 hover:underline">
      Back to Today
    </Link>
  </main>
);

export default NotFound;
