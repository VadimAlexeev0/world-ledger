// Screenshots signed-in pages for visual QA, against a deployed stage or the local dev server.
//
// usage:
//   pnpm --filter @world-ledger/qa shot plans/story.json [--local] [--dark] [--width 390]
//   pnpm --filter @world-ledger/qa shot [--local] [--stage canary] [--width 1440] [--dark] [--full] /next /next/graph
//
// Against the local dev server (`pnpm dev:web`, port 3001) the app's calls to its API at
// localhost:3000 are answered by the stage's API with the QA account's session, so local pages
// render real data without a local server.
//
// A plan is { local?, stage?, shots: Shot[] }. Screenshots land in .local/shots/<name>.png.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { launch } from "puppeteer";
import type { Browser, HTTPRequest, Page } from "puppeteer";

import { accountFile, localDir, stageOf } from "./stage.ts";
import type { Account, Stage } from "./stage.ts";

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
  click?: string;
  // Captures only this element.
  element?: string;
  wait?: number;
}

interface Plan {
  local?: boolean;
  stage?: string;
  shots: Shot[];
}

const LOCAL_WEB = "http://localhost:3001";
const LOCAL_API = "http://localhost:3000";
const SESSION_HOURS = 3;
const HOUR_MS = 3_600_000;
const SETTLE_MS = 400;
const NAVIGATION_TIMEOUT_MS = 60_000;

interface Cookie {
  name: string;
  value: string;
}

// Flags apply on top of a plan file, so one committed plan can be shot locally or on a stage, and in
// light or dark (dark shots get a "-dark" suffix so both runs keep their files).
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
    if (arg === "--local") {
      plan.local = true;
    } else if (arg === "--stage") {
      i += 1;
      plan.stage = args[i];
    } else if (arg === "--width") {
      i += 1;
      shared.width = Number(args[i]);
    } else if (arg === "--dark") {
      shared.dark = true;
    } else if (arg === "--full") {
      shared.full = true;
    } else {
      paths.push(arg);
    }
  }
  const shots: Shot[] = [...plan.shots, ...paths.map((p) => ({ path: p }))];
  plan.shots = shots.map((shot) => {
    const merged = { ...shot, ...shared };
    if (shared.dark && merged.name && !shot.dark) {
      merged.name = `${merged.name}-dark`;
    }
    return merged;
  });
  return plan;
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

const sessionCookies = async (
  stageName: string,
  stage: Stage
): Promise<Cookie[]> => {
  const file = path.join(localDir, `cookies-${stageName}.json`);
  if (existsSync(file)) {
    const saved = JSON.parse(readFileSync(file, "utf-8")) as {
      at: number;
      cookies: Cookie[];
    };
    if (Date.now() - saved.at < SESSION_HOURS * HOUR_MS) {
      return saved.cookies;
    }
  }
  const accountPath = accountFile(stageName);
  if (!existsSync(accountPath)) {
    throw new Error(
      `No QA account for ${stageName}: run pnpm --filter @world-ledger/qa account`
    );
  }
  const account = JSON.parse(readFileSync(accountPath, "utf-8")) as Account;
  const cookies = await signIn(stage, account);
  writeFileSync(file, JSON.stringify({ at: Date.now(), cookies }));
  return cookies;
};

const corsHeaders = {
  "access-control-allow-origin": LOCAL_WEB,
  "access-control-allow-credentials": "true",
  "access-control-allow-headers": "content-type, authorization",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
};

// Answers the local app's API calls from the stage's API, signed in as the QA account.
const relayToStage = async (
  request: HTTPRequest,
  stage: Stage,
  cookie: string
): Promise<void> => {
  const url = request.url();
  if (!url.startsWith(LOCAL_API)) {
    await request.continue();
    return;
  }
  if (request.method() === "OPTIONS") {
    await request.respond({ status: 204, headers: corsHeaders });
    return;
  }
  try {
    const response = await fetch(stage.api + url.slice(LOCAL_API.length), {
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

const openPage = async (
  browser: Browser,
  plan: Plan,
  stage: Stage,
  cookies: Cookie[],
  shot: Shot
): Promise<Page> => {
  const page = await browser.newPage();
  page.on("pageerror", (error) =>
    console.log(`  page error: ${String(error)}`)
  );
  page.on("console", (message) => {
    if (message.type() === "error") {
      console.log(`  console: ${message.text().slice(0, 300)}`);
    }
  });
  await page.setViewport({
    width: shot.width ?? 1440,
    height: shot.height ?? 900,
    deviceScaleFactor: shot.scale ?? 1,
  });
  await page.evaluateOnNewDocument(
    (theme: string) => {
      localStorage.setItem("theme", theme);
    },
    shot.dark ? "dark" : "light"
  );
  if (plan.local) {
    const cookie = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
    await page.setRequestInterception(true);
    page.on("request", (request) => relayToStage(request, stage, cookie));
  }
  return page;
};

const capture = async (page: Page, shot: Shot, file: string): Promise<void> => {
  if (shot.scroll) {
    await page.evaluate((selector: string) => {
      document.querySelector(selector)?.scrollIntoView({ block: "start" });
    }, shot.scroll);
  }
  if (shot.y) {
    await page.evaluate((y: number) => window.scrollTo(0, y), shot.y);
  }
  if (shot.click) {
    await page.click(shot.click);
  }
  if (shot.hover) {
    await page.hover(shot.hover);
  }
  await sleep(shot.wait ?? SETTLE_MS);
  if (shot.element) {
    const element = await page.$(shot.element);
    if (!element) {
      throw new Error(`No element ${shot.element}`);
    }
    await element.screenshot({ path: file as `${string}.png` });
    return;
  }
  await page.screenshot({
    path: file as `${string}.png`,
    fullPage: shot.full ?? false,
  });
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

// The dev server's devtools buttons float in the bottom corners; they are not part of the page.
const hideDevtools = (page: Page) =>
  page.evaluate(() => {
    for (const el of document.body.querySelectorAll<HTMLElement>(
      "body > *, body > * > *"
    )) {
      const rect = el.getBoundingClientRect();
      const fixed = getComputedStyle(el).position === "fixed";
      if (
        fixed &&
        rect.width < 400 &&
        rect.bottom > window.innerHeight - 140 &&
        !el.closest(".reader")
      ) {
        el.style.display = "none";
      }
    }
  });

const nameOf = (shot: Shot): string =>
  shot.name ??
  `${shot.path.replaceAll(/[^a-z0-9]+/giu, "-").replaceAll(/^-|-$/gu, "") || "root"}${shot.dark ? "-dark" : ""}-${shot.width ?? 1440}`;

const main = async (): Promise<void> => {
  const plan = parseArgs(process.argv.slice(2));
  const stageName = plan.stage ?? "canary";
  const stage = stageOf(stageName);
  const cookies = await sessionCookies(stageName, stage);
  const outDir = path.join(localDir, "shots");
  mkdirSync(outDir, { recursive: true });

  const browser = await launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--font-render-hinting=none",
      "--force-color-profile=srgb",
    ],
  });
  if (!plan.local) {
    const domain = new URL(stage.web).hostname.split(".").slice(-3).join(".");
    await browser.setCookie(
      ...cookies.map((c) => ({
        ...c,
        domain: `.${domain}`,
        path: "/",
        secure: true,
        httpOnly: true,
      }))
    );
  }
  const base = plan.local ? LOCAL_WEB : stage.web;
  // Shots run in order, one page at a time, sharing the browser and its session.
  for (const shot of plan.shots) {
    const page = await openPage(browser, plan, stage, cookies, shot);
    await page.goto(base + shot.path, {
      waitUntil: "networkidle0",
      timeout: NAVIGATION_TIMEOUT_MS,
    });
    await page.evaluate(() => document.fonts.ready);
    await applyHoverRules(page);
    if (plan.local) {
      await hideDevtools(page);
    }
    const file = path.join(outDir, `${nameOf(shot)}.png`);
    await capture(page, shot, file);
    console.log(file);
    await page.close();
  }
  await browser.close();
};

await main();
