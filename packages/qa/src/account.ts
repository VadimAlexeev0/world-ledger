// Creates a verified reader account for automated QA on a stage, without sending mail: sign-up is
// invite-only and the verification email could not be received anyway.
//
// usage: pnpm --filter @world-ledger/qa account [stage]
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";

import { hashPassword } from "better-auth/crypto";

import { accountFile, localDir, queryD1, stageOf } from "./stage.ts";
import type { Account } from "./stage.ts";

const PASSWORD_BYTES = 18;

const main = async (): Promise<void> => {
  const stageName = process.argv[2] ?? "canary";
  const stage = stageOf(stageName);
  const file = accountFile(stageName);
  if (existsSync(file)) {
    console.log(`${file} already exists; delete it to make a new account`);
    return;
  }
  mkdirSync(localDir, { recursive: true });
  const account: Account = {
    email: `qa-${randomBytes(3).toString("hex")}@worldledger.invalid`,
    password: randomBytes(PASSWORD_BYTES).toString("base64url"),
    userId: `qa_${randomUUID().replaceAll("-", "").slice(0, 20)}`,
  };
  const hash = await hashPassword(account.password);
  const now = Date.now();
  queryD1(
    stage.database,
    `INSERT INTO user (id, name, email, email_verified, role, banned, created_at, updated_at)
     VALUES ('${account.userId}', 'QA bot', '${account.email}', 1, 'reader', 0, ${now}, ${now});
     INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
     VALUES ('acc_${account.userId}', '${account.userId}', 'credential', '${account.userId}', '${hash}', ${now}, ${now});`
  );
  writeFileSync(file, JSON.stringify(account, null, 2));
  console.log(
    `created ${account.email} on ${stageName}; credentials in ${file}`
  );
};

await main();
