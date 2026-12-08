// The performance budget per route (DESIGN.md §11.3: at most 200KB of gzipped JS a route). Reads
// the web app's client build, follows each route chunk's static imports from the entry, and sums
// the gzipped size of everything a first visit to that route loads. Dynamic imports (a map, a
// sheet) load later and are listed apart.
//
// usage: pnpm --filter @world-ledger/qa bundle [--dist apps/web/dist/client]
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const BUDGET_KB = 200;
const KB = 1024;

const args = process.argv.slice(2);
const at = args.indexOf("--dist");
const dist = path.resolve(
  at === -1
    ? path.join(import.meta.dirname, "../../../apps/web/dist/client")
    : (args[at + 1] ?? "")
);
const assets = path.join(dist, "assets");
const files = readdirSync(assets).filter((f) => f.endsWith(".js"));
const source = new Map(
  files.map((f) => [f, readFileSync(path.join(assets, f), "utf-8")])
);
const gz = new Map([...source].map(([f, text]) => [f, gzipSync(text).length]));

// Built chunks quote their paths with ', " or `.
const STATIC = /(?:import|from)\s*["'`]\.\/(?<file>[\w.-]+\.js)["'`]/gu;
const DYNAMIC = /import\(\s*["'`]\.\/(?<file>[\w.-]+\.js)["'`]\s*\)/gu;
const filesIn = (text: string, pattern: RegExp) =>
  [...text.matchAll(pattern)].flatMap((m) =>
    m.groups?.file ? [m.groups.file] : []
  );

const closure = (start: string): Set<string> => {
  const seen = new Set<string>();
  const stack = [start];
  for (let next = stack.pop(); next; next = stack.pop()) {
    if (!seen.has(next) && source.has(next)) {
      seen.add(next);
      stack.push(...filesIn(source.get(next) ?? "", STATIC));
    }
  }
  return seen;
};

const html = readdirSync(dist).find((f) => f.endsWith(".html"));
const entry =
  files.find((f) => f.startsWith("index-")) ??
  (html
    ? filesIn(readFileSync(path.join(dist, html), "utf-8"), STATIC)[0]
    : undefined);
if (!entry) {
  throw new Error(`no entry chunk in ${assets}`);
}
const base = closure(entry);
const sum = (set: Set<string>) =>
  [...set].reduce((n, f) => n + (gz.get(f) ?? 0), 0);
const kb = (bytes: number) => `${(bytes / KB).toFixed(1)}KB`;

// Route chunks are the entry's dynamic imports: TanStack Router splits each route. The reader's
// layout (routes/_reader/route.tsx, split as route-*) loads under every page but sign-in and reset.
const ROUTE =
  /component:[^;]{0,120}?import\(\s*["'`]\.\/(?<file>[\w.-]+\.js)["'`]/gu;
const routes = filesIn(source.get(entry) ?? "", ROUTE);
const layout = routes.find((f) => f.startsWith("route-"));
const OUTSIDE = ["login-", "reset-password-"];
console.log(`entry ${entry}: ${kb(sum(base))} with its static imports`);
let over = 0;
for (const route of [...new Set(routes)].toSorted()) {
  const underLayout =
    layout && route !== layout && !OUTSIDE.some((p) => route.startsWith(p));
  const all = new Set([
    ...base,
    ...closure(route),
    ...(underLayout ? closure(layout) : []),
  ]);
  const total = sum(all);
  const later = [...all].flatMap((f) => filesIn(source.get(f) ?? "", DYNAMIC));
  const lazy = [...new Set(later)].filter(
    (f) => !all.has(f) && !routes.includes(f)
  );
  const flag = total > BUDGET_KB * KB ? "  OVER BUDGET" : "";
  if (flag) {
    over += 1;
  }
  console.log(
    `${route.padEnd(40)} ${kb(total).padStart(9)}${flag}${lazy.length > 0 ? `   later: ${lazy.map((f) => `${f} ${kb(gz.get(f) ?? 0)}`).join(", ")}` : ""}`
  );
}
console.log(
  over === 0
    ? `every route within ${BUDGET_KB}KB`
    : `${over} routes over ${BUDGET_KB}KB`
);
process.exitCode = over === 0 ? 0 : 1;
