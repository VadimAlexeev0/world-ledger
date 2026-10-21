// Creates a verified reader account for automated QA on a stage, without sending mail: sign-up is
// invite-only and the verification email could not be received anyway.
//
// usage: pnpm --filter @world-ledger/qa account [stage]
//
// On the local stage it writes straight into the local D1 (.local/d1). Run it again after a fresh
// seed: it keeps the saved credentials and puts the account back if the database lost it.
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { LOCAL_D1_DIR, localD1 } from "@world-ledger/db/local";
import {
  account as accountTable,
  user as userTable,
} from "@world-ledger/db/schema/auth";
import { hashPassword } from "better-auth/crypto";

import {
  LOCAL_STAGE,
  accountFile,
  localDir,
  queryD1,
  stageOf,
} from "./stage.ts";
import type { Account } from "./stage.ts";

const PASSWORD_BYTES = 18;

const newAccount = (): Account => ({
  email: `qa-${randomBytes(3).toString("hex")}@worldledger.invalid`,
  password: randomBytes(PASSWORD_BYTES).toString("base64url"),
  userId: `qa_${randomUUID().replaceAll("-", "").slice(0, 20)}`,
});

// Returns false when the account was already there.
const insertLocal = async (
  account: Account,
  role: "reader" | "admin"
): Promise<boolean> => {
  const { db, dispose } = await localD1(LOCAL_D1_DIR);
  try {
    const existing = await db.query.user.findFirst({
      where: { id: account.userId },
    });
    if (existing) {
      return false;
    }
    const hash = await hashPassword(account.password);
    const now = new Date();
    await db.batch([
      db.insert(userTable).values({
        id: account.userId,
        name: "QA bot",
        email: account.email,
        emailVerified: true,
        role,
        banned: false,
        createdAt: now,
        updatedAt: now,
      }),
      db.insert(accountTable).values({
        id: `acc_${account.userId}`,
        accountId: account.userId,
        providerId: "credential",
        userId: account.userId,
        password: hash,
        createdAt: now,
        updatedAt: now,
      }),
    ]);
    return true;
  } finally {
    await dispose();
  }
};

const insertRemote = async (
  database: string,
  account: Account
): Promise<void> => {
  const hash = await hashPassword(account.password);
  const now = Date.now();
  queryD1(
    database,
    `INSERT INTO user (id, name, email, email_verified, role, banned, created_at, updated_at)
     VALUES ('${account.userId}', 'QA bot', '${account.email}', 1, 'reader', 0, ${now}, ${now});
     INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
     VALUES ('acc_${account.userId}', '${account.userId}', 'credential', '${account.userId}', '${hash}', ${now}, ${now});`
  );
};

const main = async (): Promise<void> => {
  const stageName = process.argv[2] ?? "canary";
  const stage = stageOf(stageName);
  // The owner's account, for shooting the console and record menus, exists only on the local stack.
  const owner = process.argv.includes("--owner");
  const local = stageName === LOCAL_STAGE;
  if (owner && !local) {
    throw new Error("An owner account is made only on the local stack");
  }
  const file = accountFile(stageName, owner);
  if (existsSync(file) && !local) {
    console.log(`${file} already exists; delete it to make a new account`);
    return;
  }
  mkdirSync(localDir, { recursive: true });
  const saved = existsSync(file);
  const account = saved
    ? (JSON.parse(readFileSync(file, "utf-8")) as Account)
    : newAccount();
  if (local) {
    const created = await insertLocal(account, owner ? "admin" : "reader");
    if (!created) {
      console.log(`${account.email} is already in the local D1 (${file})`);
      return;
    }
  } else {
    await insertRemote(stage.database, account);
  }
  if (!saved) {
    writeFileSync(file, JSON.stringify(account, null, 2));
  }
  console.log(
    `created ${account.email} on ${stageName}; credentials in ${file}`
  );
};

await main();
