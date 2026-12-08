// The reading app on this machine from nothing but the repository: fills the local ledger with
// the fixture stories if there is none, makes a local owner account, then runs the API and the
// web app until interrupted. It needs no key and no cloud account, and touches no remote resource.
//
// usage: pnpm demo [--reseed]
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { LOCAL_D1_DIR } from "@world-ledger/db/local";

import { LOCAL_STAGE, accountFile, stageOf } from "./stage.ts";
import type { Account } from "./stage.ts";

const ROOT = path.join(import.meta.dirname, "..", "..", "..");
const QA = ["--filter", "@world-ledger/qa"];
const { api, web } = stageOf(LOCAL_STAGE);

// Each command leads its own process group, so stopping the demo stops what pnpm started too.
const start = (args: string[], env: NodeJS.ProcessEnv = {}): ChildProcess =>
  spawn("pnpm", args, {
    cwd: ROOT,
    detached: true,
    env: { ...process.env, ...env },
    stdio: "inherit",
  });

const exitCode = async (child: ChildProcess): Promise<number> => {
  const [code] = (await once(child, "exit")) as [number | null];
  return code ?? 1;
};

const run = async (args: string[]): Promise<void> => {
  const code = await exitCode(start(args));
  if (code !== 0) {
    throw new Error(`pnpm ${args.join(" ")} exited with ${code}`);
  }
};

const stop = (children: ChildProcess[]): void => {
  for (const child of children) {
    if (child.pid !== undefined && child.exitCode === null) {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        // It had already gone.
      }
    }
  }
};

const main = async (): Promise<void> => {
  if (process.argv.includes("--reseed") || !existsSync(LOCAL_D1_DIR)) {
    await run([...QA, "seed"]);
  }
  await run([...QA, "account", LOCAL_STAGE, "--owner"]);
  const owner = JSON.parse(
    readFileSync(accountFile(LOCAL_STAGE, true), "utf-8")
  ) as Account;

  console.log(`
World Ledger, local demo

  Read:     ${web}
  Console:  ${web}/console
            sign in as ${owner.email}
            password   ${owner.password}

The account exists only in this machine's database. Ctrl+C stops the demo.
`);

  const servers = [
    start(["--filter", "server", "dev:local"]),
    start(["--filter", "web", "dev:bare"], { VITE_SERVER_URL: api }),
  ];
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => stop(servers));
  }
  // Either one ending ends the demo: the app is no use without its API, nor the API alone.
  const code = await Promise.race(servers.map(exitCode));
  stop(servers);
  process.exitCode = code;
};

await main();
