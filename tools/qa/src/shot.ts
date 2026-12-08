// Screenshots signed-in pages for visual QA, and checks each one for accessibility with axe.
//
// usage:
//   pnpm --filter @world-ledger/qa shot plans/pages.json --local [--dark] [--phone | --width 390] [--no-axe]
//   pnpm --filter @world-ledger/qa shot [--stage <stage>] [--width 1440] [--dark] [--full] / /graph
//   pnpm --filter @world-ledger/qa shot plans/pages.json --relay <stage>
//
// --local shoots the local stack: the web dev server (port 3001) talking straight to the local API
// server (port 3000), signed in as the local QA account (`account local`). --relay <stage> shoots the
// dev server too, but answers its API calls from that stage's API with the stage's QA account.
// Canary is frozen until cut-over: don't relay to it or shoot it.
//
// A plan is { local?, relay?, stage?, shots: Shot[] }. Screenshots land in .local/shots/<name>.png and
// axe results in .local/axe/<name>.json. Named shots get "-dark" with --dark and "-<width>" with
// --width or --phone, so runs at other settings keep their files. Any axe violation exits with 1.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import type {
  AxeResults,
  ElementContext,
  NodeResult,
  Result,
  RunOptions,
} from "axe-core";
import { launch } from "puppeteer";
import type {
  Browser,
  CookieData,
  HTTPRequest,
  KeyInput,
  Page,
} from "puppeteer";

import { LOCAL_STAGE, accountFile, localDir, stageOf } from "./stage.ts";
import type { Account, Stage } from "./stage.ts";

declare global {
  interface Window {
    axe: {
      run: (
        context: ElementContext,
        options: RunOptions
      ) => Promise<AxeResults>;
    };
  }
}

interface Shot {
  path: string;
  name?: string;
  width?: number;
  height?: number;
  scale?: number;
  full?: boolean;
  dark?: boolean;
  // Scrolls this element to the top of the viewport before the shot.
  scroll?: string;
  // Or scrolls the page down this many pixels.
  y?: number;
  // Hovers this element, e.g. to open a peek.
  hover?: string;
  // Local stack only: POSTs this path to the local API server once the page is open, e.g.
  // "/dev/update/<story>" to file a test update, then waits for the ping it brings.
  post?: string;
  // Clicks this element; a list clicks each in turn, letting what the last click opened settle.
  click?: string | string[];
  // Taps this element with a finger, e.g. to open a peek as a bottom sheet; a list taps each in
  // turn, letting what the last tap opened settle between them.
  tap?: string | string[];
  // Types this text into whatever has focus after the click, e.g. the search palette.
  type?: string;
  // Presses these keys in turn after typing, e.g. ["ArrowDown", "Enter"].
  keys?: KeyInput[];
  // Captures only this element.
  element?: string;
  wait?: number;
}

interface Plan {
  local?: boolean;
  relay?: string;
  stage?: string;
  axe?: boolean;
  // Signs in as the local owner, who sees the console and the record menus.
  owner?: boolean;
  // Shoots without signing in: the account screens a visitor sees.
  signedOut?: boolean;
  shots: Shot[];
}

// Where the shots are taken and who signs in.
interface Target {
  stageName: string;
  stage: Stage;
  web: string;
  relay: boolean;
  devServer: boolean;
}

// Canary is frozen until cut-over: only an explicit --stage reaches a deployed stage.
const DEFAULT_STAGE = LOCAL_STAGE;
const LOCAL = stageOf(LOCAL_STAGE);
const PHONE_WIDTH = 390;
const DEFAULT_WIDTH = 1440;
const DEFAULT_HEIGHT = 900;
const SESSION_HOURS = 3;
const HOUR_MS = 3_600_000;
const SETTLE_MS = 400;
// The local server checks its write log every 2s; the page then asks how many updates landed.
const PING_SETTLE_MS = 3500;
const TYPE_DELAY_MS = 30;
const NAVIGATION_TIMEOUT_MS = 60_000;
const LOGIN_PATH = "/login";
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const AXE_TARGETS_SHOWN = 3;
// The dev server's devtools, found by the libraries' own class names. hideDevtools marks their
// containers with the attribute, and axe leaves them out.
const DEVTOOLS_SELECTOR =
  ".tsqd-parent-container, [class*='TanStackRouterDevtools']";
const DEVTOOLS_ATTRIBUTE = "data-qa-devtools";
// tsx compiles with esbuild's keepNames, which wraps named functions inside page.evaluate callbacks
// in a __name() helper. The callbacks run in the page, so the page gets a stand-in.
const KEEP_NAMES_SHIM = "globalThis.__name = (fn) => fn;";

interface Cookie {
  name: string;
  value: string;
}

const widthOf = (value: string | undefined): number => {
  const width = Number(value);
  if (!Number.isInteger(width) || width <= 0) {
    throw new Error(`--width needs a width in pixels, not ${value}`);
  }
  return width;
};

// Flags apply on top of a plan file, so one committed plan can be shot locally or on a stage, in
// light or dark, at any width. Named shots get a suffix for each flag that changes them, so runs at
// other settings keep their files.
const parseArgs = (args: string[]): Plan => {
  const [first] = args;
  const fromFile = first?.endsWith(".json") ?? false;
  const plan: Plan = fromFile
    ? (JSON.parse(readFileSync(first ?? "", "utf-8")) as Plan)
    : { shots: [] };
  const shared: Partial<Shot> = {};
  const paths: string[] = [];
  for (let i = fromFile ? 1 : 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    switch (arg) {
      case "--local": {
        plan.local = true;
        break;
      }
      case "--relay": {
        i += 1;
        plan.relay = args[i];
        break;
      }
      case "--stage": {
        i += 1;
        plan.stage = args[i];
        break;
      }
      case "--width": {
        i += 1;
        shared.width = widthOf(args[i]);
        break;
      }
      case "--phone": {
        shared.width = PHONE_WIDTH;
        break;
      }
      case "--dark": {
        shared.dark = true;
        break;
      }
      case "--full": {
        shared.full = true;
        break;
      }
      case "--no-axe": {
        plan.axe = false;
        break;
      }
      case "--owner": {
        plan.owner = true;
        break;
      }
      default: {
        if (arg.startsWith("--")) {
          throw new Error(`Unknown flag ${arg}`);
        }
        paths.push(arg);
      }
    }
  }
  const shots: Shot[] = [...plan.shots, ...paths.map((p) => ({ path: p }))];
  plan.shots = shots.map((shot) => {
    const merged = { ...shot, ...shared };
    if (merged.name) {
      const dark = shared.dark && !shot.dark ? "-dark" : "";
      const width = shared.width ? `-${shared.width}` : "";
      merged.name = `${merged.name}${dark}${width}`;
    }
    return merged;
  });
  return plan;
};

const targetOf = (plan: Plan): Target => {
  if (plan.relay) {
    return {
      stageName: plan.relay,
      stage: stageOf(plan.relay),
      web: LOCAL.web,
      relay: true,
      devServer: true,
    };
  }
  if (plan.local && plan.stage && plan.stage !== LOCAL_STAGE) {
    throw new Error(
      `--local shoots the local stack; use --relay ${plan.stage} to answer the dev server's API calls from ${plan.stage}`
    );
  }
  const stageName = plan.local ? LOCAL_STAGE : (plan.stage ?? DEFAULT_STAGE);
  const stage = stageOf(stageName);
  return {
    stageName,
    stage,
    web: stage.web,
    relay: false,
    devServer: stageName === LOCAL_STAGE,
  };
};

const signIn = async (stage: Stage, account: Account): Promise<Cookie[]> => {
  const response = await fetch(`${stage.api}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: stage.web },
    body: JSON.stringify({ email: account.email, password: account.password }),
  });
  if (!response.ok) {
    throw new Error(
      `Sign-in failed with ${response.status}: ${await response.text()}`
    );
  }
  return response.headers.getSetCookie().map((header) => {
    const [pair = ""] = header.split(";");
    const at = pair.indexOf("=");
    return { name: pair.slice(0, at), value: pair.slice(at + 1) };
  });
};

const cookieHeader = (cookies: Cookie[]): string =>
  cookies.map((c) => `${c.name}=${c.value}`).join("; ");

// Whether the API still knows the session these cookies carry.
const sessionIsLive = async (
  stage: Stage,
  cookies: Cookie[]
): Promise<boolean> => {
  const response = await fetch(`${stage.api}/api/auth/get-session`, {
    headers: { cookie: cookieHeader(cookies), origin: stage.web },
  });
  return response.ok && (await response.json()) !== null;
};

const sessionCookies = async (
  stageName: string,
  stage: Stage,
  owner: boolean
): Promise<Cookie[]> => {
  const file = path.join(
    localDir,
    `cookies-${stageName}${owner ? "-owner" : ""}.json`
  );
  if (existsSync(file)) {
    const saved = JSON.parse(readFileSync(file, "utf-8")) as {
      at: number;
      cookies: Cookie[];
    };
    const fresh = Date.now() - saved.at < SESSION_HOURS * HOUR_MS;
    // A new seed wipes the local D1 and its sessions, so local cookies are checked before use. The
    // check is skipped on remote stages: reading a session can extend it, which is a write.
    if (
      fresh &&
      (stageName !== LOCAL_STAGE || (await sessionIsLive(stage, saved.cookies)))
    ) {
      return saved.cookies;
    }
  }
  const accountPath = accountFile(stageName, owner);
  if (!existsSync(accountPath)) {
    throw new Error(
      `No QA account for ${stageName}: run pnpm --filter @world-ledger/qa account ${stageName}${owner ? " --owner" : ""}`
    );
  }
  const account = JSON.parse(readFileSync(accountPath, "utf-8")) as Account;
  const cookies = await signIn(stage, account);
  writeFileSync(file, JSON.stringify({ at: Date.now(), cookies }));
  return cookies;
};

// The local API sets its cookies on localhost with SameSite=None, and the app's credentialed calls
// from port 3001 to port 3000 carry them. Deployed stages share their parent domain.
const browserCookies = (stage: Stage, cookies: Cookie[]): CookieData[] => {
  const { hostname } = new URL(stage.web);
  const local = hostname === "localhost";
  const domain = local
    ? hostname
    : `.${hostname.split(".").slice(-3).join(".")}`;
  return cookies.map((c) => ({
    ...c,
    domain,
    path: "/",
    secure: true,
    httpOnly: true,
    ...(local ? { sameSite: "None" as const } : {}),
  }));
};

const corsHeaders = {
  "access-control-allow-origin": LOCAL.web,
  "access-control-allow-credentials": "true",
  "access-control-allow-headers": "content-type, authorization",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
};

// With --relay: answers the dev server's API calls from the stage's API, signed in as the QA account.
const relayToStage = async (
  request: HTTPRequest,
  stage: Stage,
  cookie: string
): Promise<void> => {
  const url = request.url();
  if (!url.startsWith(LOCAL.api)) {
    await request.continue();
    return;
  }
  if (request.method() === "OPTIONS") {
    await request.respond({ status: 204, headers: corsHeaders });
    return;
  }
  try {
    const response = await fetch(stage.api + url.slice(LOCAL.api.length), {
      method: request.method(),
      headers: { ...request.headers(), cookie, origin: stage.web },
      body: request.postData(),
    });
    await request.respond({
      status: response.status,
      headers: {
        ...corsHeaders,
        "content-type":
          response.headers.get("content-type") ?? "application/json",
      },
      body: Buffer.from(await response.arrayBuffer()),
    });
  } catch (error) {
    await request.respond({
      status: 502,
      headers: corsHeaders,
      body: String(error),
    });
  }
};

// A page drawn on the server that React must redraw in the browser wastes the server's work and
// flashes: any hydration failure fails the plan (21 Oct 2026: "$5.3bn" on the server, "$5.3B" in
// Chrome).
const HYDRATION_FAILED = /Hydration failed|didn't match the client/u;
let hydrationFailures = 0;

const openPage = async (
  browser: Browser,
  target: Target,
  cookies: Cookie[],
  shot: Shot
): Promise<Page> => {
  const page = await browser.newPage();
  page.on("pageerror", (error) => {
    const text = String(error);
    if (HYDRATION_FAILED.test(text)) {
      hydrationFailures += 1;
    }
    console.log(`  page error: ${text}`);
  });
  page.on("console", (message) => {
    if (message.type() === "error") {
      console.log(`  console: ${message.text().slice(0, 1000)}`);
    }
  });
  await page.setViewport({
    width: shot.width ?? DEFAULT_WIDTH,
    height: shot.height ?? DEFAULT_HEIGHT,
    deviceScaleFactor: shot.scale ?? 1,
    // A shot that taps is a touch screen.
    hasTouch: shot.tap !== undefined,
  });
  await page.evaluateOnNewDocument(KEEP_NAMES_SHIM);
  await page.evaluateOnNewDocument(
    (theme: string) => {
      localStorage.setItem("theme", theme);
    },
    shot.dark ? "dark" : "light"
  );
  if (target.relay) {
    const cookie = cookieHeader(cookies);
    await page.setRequestInterception(true);
    page.on("request", (request) =>
      relayToStage(request, target.stage, cookie)
    );
  }
  return page;
};

const interact = async (page: Page, shot: Shot): Promise<void> => {
  if (shot.scroll) {
    await page.evaluate((selector: string) => {
      document.querySelector(selector)?.scrollIntoView({ block: "start" });
    }, shot.scroll);
  }
  if (shot.y) {
    await page.evaluate((y: number) => window.scrollTo(0, y), shot.y);
  }
  for (const [i, selector] of [shot.click ?? []].flat().entries()) {
    if (i > 0) {
      // oxlint-disable-next-line no-await-in-loop -- each click acts on what the last one opened
      await sleep(SETTLE_MS);
    }
    // oxlint-disable-next-line no-await-in-loop -- clicks land in order
    await page.click(selector);
  }
  for (const [i, selector] of [shot.tap ?? []].flat().entries()) {
    if (i > 0) {
      // oxlint-disable-next-line no-await-in-loop -- each tap acts on what the last one opened
      await sleep(SETTLE_MS);
    }
    // oxlint-disable-next-line no-await-in-loop -- taps land in order
    await page.tap(selector);
  }
  if (shot.type) {
    await page.keyboard.type(shot.type, { delay: TYPE_DELAY_MS });
  }
  for (const key of shot.keys ?? []) {
    // oxlint-disable-next-line no-await-in-loop -- keys are pressed in order
    await page.keyboard.press(key);
  }
  if (shot.hover) {
    await page.hover(shot.hover);
  }
  await sleep(shot.wait ?? SETTLE_MS);
};

const capture = async (page: Page, shot: Shot, file: string): Promise<void> => {
  if (shot.element) {
    const element = await page.$(shot.element);
    if (!element) {
      throw new Error(`No element ${shot.element}`);
    }
    await element.screenshot({ path: file as `${string}.png` });
    return;
  }
  if (shot.full) {
    // Puppeteer's own full-page capture stretches the page without letting it lay out again, which
    // draws the maps and the network shrunk into a corner. The window grows to the page instead,
    // as a reader's would, and the page settles before the shot.
    const viewport = page.viewport();
    const height = await page.evaluate(
      () => document.documentElement.scrollHeight
    );
    if (viewport && height > viewport.height) {
      await page.setViewport({ ...viewport, height });
      await sleep(SETTLE_MS);
    }
  }
  await page.screenshot({ path: file as `${string}.png` });
};

// Headless Chrome reports no hover-capable pointer and no flag changes that, so rules a page keeps
// for mouse users, inside @media (hover: hover), are copied out of their media query.
const applyHoverRules = (page: Page) =>
  page.evaluate(() => {
    const lifted: string[] = [];
    const visit = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if (
          rule instanceof CSSMediaRule &&
          rule.conditionText.includes("hover: hover")
        ) {
          lifted.push(...[...rule.cssRules].map((r) => r.cssText));
        } else if ("cssRules" in rule && rule.cssRules instanceof CSSRuleList) {
          visit(rule.cssRules);
        }
      }
    };
    for (const sheet of document.styleSheets) {
      try {
        visit(sheet.cssRules);
      } catch {
        // A cross-origin sheet (such as web fonts) can't be read; it holds no hover rules.
      }
    }
    const style = document.createElement("style");
    style.textContent = lifted.join("\n");
    document.head.append(style);
  });

// The dev server's devtools (TanStack Router's and Query's) float in the bottom corners; they are not
// part of the page. Each mounts in its own container under <body>, which is hidden from the shot and
// marked so axe leaves it out. A container that holds the page itself is never hidden.
const hideDevtools = (page: Page) =>
  page.evaluate(
    (selector: string, attribute: string) => {
      for (const container of document.body.children) {
        const devtools =
          container.matches(selector) || container.querySelector(selector);
        const holdsPage = container.querySelector(".reader, main");
        if (devtools && !holdsPage && container instanceof HTMLElement) {
          container.style.display = "none";
          container.setAttribute(attribute, "");
        }
      }
    },
    DEVTOOLS_SELECTOR,
    DEVTOOLS_ATTRIBUTE
  );

const runAxe = async (page: Page, source: string): Promise<AxeResults> => {
  await page.addScriptTag({ content: source });
  return page.evaluate(
    (exclude: string, tags: string[]) =>
      window.axe.run({ exclude }, { runOnly: { type: "tag", values: tags } }),
    `[${DEVTOOLS_ATTRIBUTE}]`,
    AXE_TAGS
  );
};

const targetText = (node: NodeResult): string =>
  node.target
    .map((part) => (typeof part === "string" ? part : part.join(" >>> ")))
    .join(" | ");

const describeViolation = (violation: Result): string => {
  const shown = violation.nodes.slice(0, AXE_TARGETS_SHOWN).map(targetText);
  const more = violation.nodes.length - shown.length;
  const extra = more > 0 ? ` (+${more} more)` : "";
  return `  axe ${violation.id} (${violation.impact ?? "unknown"}): ${violation.help}: ${shown.join(", ")}${extra}`;
};

interface RuleTally {
  impact: string;
  help: string;
  nodes: number;
  shots: string[];
}

const printAxeSummary = (checked: number, found: Map<string, RuleTally>) => {
  const total = [...found.values()].reduce((sum, t) => sum + t.nodes, 0);
  console.log(
    `\naxe: ${checked} shots checked, ${found.size} rules violated, ${total} elements`
  );
  const rules = [...found.entries()].toSorted(
    ([, a], [, b]) => b.nodes - a.nodes
  );
  for (const [id, tally] of rules) {
    console.log(
      `  ${id} (${tally.impact}): ${tally.nodes} elements in ${tally.shots.length} shots: ${tally.help}`
    );
    console.log(`    ${tally.shots.join(", ")}`);
  }
};

const tallyViolations = (
  found: Map<string, RuleTally>,
  name: string,
  results: AxeResults
): void => {
  for (const violation of results.violations) {
    console.log(describeViolation(violation));
    const tally = found.get(violation.id) ?? {
      impact: violation.impact ?? "unknown",
      help: violation.help,
      nodes: 0,
      shots: [],
    };
    tally.nodes += violation.nodes.length;
    tally.shots.push(name);
    found.set(violation.id, tally);
  }
};

const nameOf = (shot: Shot): string =>
  shot.name ??
  `${shot.path.replaceAll(/[^a-z0-9]+/giu, "-").replaceAll(/^-|-$/gu, "") || "root"}${shot.dark ? "-dark" : ""}-${shot.width ?? DEFAULT_WIDTH}`;

const outDirs = () => {
  const shots = path.join(localDir, "shots");
  const axe = path.join(localDir, "axe");
  mkdirSync(shots, { recursive: true });
  mkdirSync(axe, { recursive: true });
  return { shots, axe };
};

const main = async (): Promise<void> => {
  const plan = parseArgs(process.argv.slice(2));
  const target = targetOf(plan);
  if (plan.owner && target.stageName !== LOCAL_STAGE) {
    throw new Error("--owner shoots the local stack only");
  }
  const cookies = plan.signedOut
    ? []
    : await sessionCookies(target.stageName, target.stage, plan.owner ?? false);
  const dirs = outDirs();
  const axeSource =
    plan.axe === false
      ? null
      : readFileSync(
          createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
          "utf-8"
        );
  const found = new Map<string, RuleTally>();
  let checked = 0;

  const browser = await launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--font-render-hinting=none",
      "--force-color-profile=srgb",
    ],
  });
  try {
    if (!target.relay) {
      await browser.setCookie(...browserCookies(target.stage, cookies));
    }
    // Shots run in order, one page at a time, sharing the browser and its session.
    for (const shot of plan.shots) {
      const page = await openPage(browser, target, cookies, shot);
      await page.goto(target.web + shot.path, {
        waitUntil: "networkidle0",
        timeout: NAVIGATION_TIMEOUT_MS,
      });
      // Signed out, a reader page sending the visitor to sign in is what should happen.
      if (
        !plan.signedOut &&
        new URL(page.url()).pathname === LOGIN_PATH &&
        !shot.path.startsWith(LOGIN_PATH)
      ) {
        throw new Error(
          `${shot.path} redirected to ${LOGIN_PATH}: the session was not accepted. Delete .local/cookies-${target.stageName}.json and try again.`
        );
      }
      await page.evaluate(() => document.fonts.ready);
      await applyHoverRules(page);
      if (target.devServer) {
        await hideDevtools(page);
      }
      const name = nameOf(shot);
      const file = path.join(dirs.shots, `${name}.png`);
      if (shot.post) {
        if (target.stageName !== LOCAL_STAGE) {
          throw new Error(`${name}: "post" runs only against the local stack`);
        }
        const posted = await fetch(`${LOCAL.api}${shot.post}`, {
          method: "POST",
        });
        if (!posted.ok) {
          throw new Error(
            `${name}: POST ${shot.post} answered ${posted.status}`
          );
        }
        await sleep(PING_SETTLE_MS);
      }
      await interact(page, shot);
      await capture(page, shot, file);
      console.log(file);
      if (axeSource) {
        const results = await runAxe(page, axeSource);
        writeFileSync(
          path.join(dirs.axe, `${name}.json`),
          JSON.stringify(results, null, 2)
        );
        tallyViolations(found, name, results);
        checked += 1;
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
  if (axeSource) {
    printAxeSummary(checked, found);
    if (found.size > 0) {
      process.exitCode = 1;
    }
  }
  if (hydrationFailures > 0) {
    console.log(`\nhydration: ${hydrationFailures} pages failed to hydrate`);
    process.exitCode = 1;
  }
};

await main();
