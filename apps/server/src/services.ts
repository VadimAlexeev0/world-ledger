import { createAuth as createConfiguredAuth } from "@world-ledger/auth";
import type { SendMail } from "@world-ledger/auth";
import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";

import { ENV } from "./env.server";

export const getDb = (): Database => createDb(ENV);
const sendMail: SendMail = async ({ to, subject, text }) => {
  try {
    await ENV.EMAIL.send({
      from: { name: "World Ledger", email: ENV.MAIL_SENDER },
      to,
      subject,
      text,
    });
  } catch (error) {
    // Better Auth logs only the stack of a failed send; the reason (a recipient Cloudflare will not
    // deliver to, a domain not set up for sending) is in the message (21 Oct: the owner's
    // verification never came, and the log did not say why).
    console.error(
      `Mail "${subject}" was not sent: ${error instanceof Error ? error.message : String(error)}`
    );
    throw error;
  }
};

export const createAuth = async (database?: Database) =>
  createConfiguredAuth(ENV, database ?? (await getDb()), sendMail);
