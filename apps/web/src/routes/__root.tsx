import type { QueryClient } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRouteWithContext,
} from "@tanstack/react-router";
import { TanStackRouterDevtools } from "@tanstack/react-router-devtools";
import { ThemeProvider } from "next-themes";
import { Suspense, lazy } from "react";

import type { orpc } from "@/utils/orpc";

import appCss from "../index.css?url";

// The toaster and its library load after the page: toasts only follow a failed refresh or an
// owner's action, by which time it has arrived (design.md §11.3).
const Toaster = lazy(async () => {
  const { Toaster: Loaded } =
    await import("@world-ledger/ui/components/sonner");
  return { default: Loaded };
});

export interface RouterAppContext {
  orpc: typeof orpc;
  queryClient: QueryClient;
}

const FONTS =
  "https://fonts.googleapis.com/css2?family=Inter:opsz,wght@14..32,400..700&display=swap";

const RootDocument = () => (
  <html lang="en" suppressHydrationWarning>
    <head>
      <HeadContent />
    </head>
    <body className="min-h-svh">
      <ThemeProvider
        attribute="class"
        defaultTheme="system"
        enableSystem
        disableTransitionOnChange
      >
        <a
          href="#main"
          className="focus:bg-background sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2"
        >
          Skip to content
        </a>
        <div className="flex min-h-svh flex-col">
          <div id="main" className="flex-1">
            <Outlet />
          </div>
        </div>
        <Suspense fallback={null}>
          <Toaster />
        </Suspense>
      </ThemeProvider>
      <TanStackRouterDevtools position="bottom-left" />
      <ReactQueryDevtools position="bottom" buttonPosition="bottom-right" />
      <Scripts />
    </body>
  </html>
);

export const Route = createRootRouteWithContext<RouterAppContext>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "World Ledger" },
      {
        name: "description",
        content:
          "A record of what is happening in the world, built from many outlets' reports: every claim traced to its sources and marked for how well it is established.",
      },
      {
        name: "theme-color",
        content: "#ffffff",
        media: "(prefers-color-scheme: light)",
      },
      {
        name: "theme-color",
        content: "#000000",
        media: "(prefers-color-scheme: dark)",
      },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      {
        rel: "preconnect",
        href: "https://fonts.gstatic.com",
        crossOrigin: "anonymous",
      },
      { rel: "stylesheet", href: FONTS },
      { rel: "stylesheet", href: appCss },
      { rel: "icon", type: "image/png", href: "/favicon.png" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
    ],
  }),

  component: RootDocument,
});
