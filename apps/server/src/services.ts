import { createAuth as createConfiguredAuth } from "@world-ledger/auth";
import type { SendMail } from "@world-ledger/auth";
import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";

import { ENV } from "./env.server";

export const getDb = (): Database => createDb(ENV);
const sendMail: SendMail = async ({ to, subject, text }) => {
  await ENV.EMAIL.send({
    from: { name: "World Ledger", email: ENV.MAIL_SENDER },
    to,
    subject,
    text,
  });
};

export const createAuth = async (database?: Database) =>
  createConfiguredAuth(ENV, database ?? (await getDb()), sendMail);
