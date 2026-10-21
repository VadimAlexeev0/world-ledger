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

/** The QA account's credentials for a stage; the owner's is local only (`account local --owner`). */
export const accountFile = (stage: string, owner = false): string =>
  path.join(localDir, `account-${stage}${owner ? "-owner" : ""}.json`);

export interface Stage {
  web: string;
  api: string;
  database: string;
  // The documents bucket: bodies, transcripts and the playground's runs.
  bucket?: string;
}

// The local reader stack: the web dev server, the local API server (`pnpm --filter server
// dev:local`) and its D1 in the repository's .local/d1. Nothing in it touches a remote resource.
export const LOCAL_STAGE = "local";
const LOCAL_DATABASE = "local";

export const stages: Record<string, Stage> = {
  [LOCAL_STAGE]: {
    web: "http://localhost:3001",
    api: "http://localhost:3000",
    database: LOCAL_DATABASE,
  },
  // Production. The owner granted access to its data for development on 20 Oct 2026; live
  // processing stays off until the owner turns it on, and nothing here can turn it on.
  prod: {
    web: "https://worldledger.co.uk",
    api: "https://api.worldledger.co.uk",
    database: "world-ledger-db-prod-ub2a6au2f2ckm4y4",
    bucket: "world-ledger-documents-prod-4sdgbypnzqfljzow",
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
  if (database === LOCAL_DATABASE) {
    throw new Error(
      "The local stage's D1 is a file in .local/d1, which wrangler can't reach"
    );
  }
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

/** One object from a stage's documents bucket, as text, or null when it is not there. */
export const getR2 = (bucket: string, key: string): string | null => {
  try {
    return execFileSync(
      "pnpm",
      [
        "dlx",
        "wrangler@4.40.0",
        "r2",
        "object",
        "get",
        `${bucket}/${key}`,
        "--remote",
        "--pipe",
      ],
      {
        env: { ...process.env, ...cloudflareEnv() },
        encoding: "utf-8",
        cwd: localDir,
        maxBuffer: 256 * 1024 * 1024,
        stdio: ["ignore", "pipe", "ignore"],
      }
    );
  } catch {
    return null;
  }
};
