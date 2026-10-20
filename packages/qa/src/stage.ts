import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

// Credentials, cookies and screenshots stay on this machine.
export const localDir = path.join(import.meta.dirname, "..", ".local");

export interface Account {
  email: string;
  password: string;
  userId: string;
}

export const accountFile = (stage: string): string =>
  path.join(localDir, `account-${stage}.json`);

export interface Stage {
  web: string;
  api: string;
  database: string;
}

export const stages: Record<string, Stage> = {
  canary: {
    web: "https://canary.worldledger.co.uk",
    api: "https://api-canary.worldledger.co.uk",
    database: "world-ledger-database-canary-xqcs2dkxbhkva46m",
  },
};

export const stageOf = (name: string): Stage => {
  const stage = stages[name];
  if (!stage) {
    throw new Error(
      `Unknown stage ${name}; known: ${Object.keys(stages).join(", ")}`
    );
  }
  return stage;
};

// Wrangler authenticates with the Alchemy profile's OAuth token. A 10000 auth error means it
// expired: run `pnpm exec alchemy profile refresh` in packages/infra.
const cloudflareEnv = (): Record<string, string> => {
  const profile = JSON.parse(
    readFileSync(
      path.join(homedir(), ".alchemy/profiles/default/cloudflare.json"),
      "utf-8"
    )
  ) as { values: { access: string; accountId: string } };
  return {
    CLOUDFLARE_API_TOKEN: profile.values.access,
    CLOUDFLARE_ACCOUNT_ID: profile.values.accountId,
  };
};

export const queryD1 = (
  database: string,
  sql: string
): Record<string, unknown>[] => {
  const output = execFileSync(
    "pnpm",
    [
      "dlx",
      "wrangler@4.40.0",
      "d1",
      "execute",
      database,
      "--remote",
      "--json",
      "--command",
      sql,
    ],
    {
      env: { ...process.env, ...cloudflareEnv() },
      encoding: "utf-8",
      cwd: localDir,
    }
  );
  const [result] = JSON.parse(output.slice(output.indexOf("["))) as {
    results: Record<string, unknown>[];
  }[];
  return result?.results ?? [];
};
