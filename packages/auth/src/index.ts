import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { expo } from "@better-auth/expo";
import type { Database } from "@world-ledger/db";
import { invite } from "@world-ledger/db/schema/app";
import * as schema from "@world-ledger/db/schema/auth";
import { APIError, betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import { eq } from "drizzle-orm";

import { ac, roles } from "./permissions";

export interface AuthConfig {
  BETTER_AUTH_URL: string;
  BETTER_AUTH_SECRET: string;
  CORS_ORIGIN: string;
  OWNER_EMAIL: string;
  AUTH_COOKIE_DOMAIN?: string;
  AUTH_COOKIE_PREFIX?: string;
}

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export type SendMail = (mail: Mail) => Promise<void>;

const normalizeEmail = (email: string): string => email.trim().toLowerCase();

const SESSION_CACHE_SECONDS = 5 * 60;

export const createAuth = (
  env: AuthConfig,
  database: Database,
  sendMail: SendMail
) => {
  const ownerEmail = normalizeEmail(env.OWNER_EMAIL);

  return betterAuth({
    database: drizzleAdapter(database, {
      provider: "sqlite",
      schema,
    }),
    trustedOrigins: [
      env.CORS_ORIGIN,
      "world-ledger://",
      "exp://",
      "http://localhost:8081",
    ],
    // Roles follow the email address, so an address must be proven before it signs in.
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await sendMail({
          to: user.email,
          subject: "Reset your World Ledger password",
          text: `Open this link to choose a new password. It expires in an hour.\n\n${url}`,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        await sendMail({
          to: user.email,
          subject: "Verify your World Ledger email",
          text: `Open this link to verify your email and sign in:\n\n${url}`,
        });
      },
    },
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    rateLimit: { storage: "database" },
    // A signed cookie spares a database read on every request; a revoked session or changed role
    // takes effect within this window.
    session: { cookieCache: { enabled: true, maxAge: SESSION_CACHE_SECONDS } },
    advanced: {
      // Stages sharing the parent domain must not read each other's sessions.
      cookiePrefix: env.AUTH_COOKIE_PREFIX || undefined,
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      crossSubDomainCookies: env.AUTH_COOKIE_DOMAIN
        ? { enabled: true, domain: env.AUTH_COOKIE_DOMAIN }
        : undefined,
      defaultCookieAttributes: env.AUTH_COOKIE_DOMAIN
        ? { sameSite: "lax", secure: true, httpOnly: true }
        : { sameSite: "none", secure: true, httpOnly: true },
    },
    databaseHooks: {
      user: {
        create: {
          // Invite-only: covers every sign-in method, not just email sign-up.
          before: async (user) => {
            const email = normalizeEmail(user.email);
            if (email === ownerEmail) {
              return { data: { ...user, email, role: "admin" } };
            }
            const [invited] = await database
              .select({ role: invite.role })
              .from(invite)
              .where(eq(invite.email, email))
              .limit(1);
            if (!invited) {
              throw new APIError("FORBIDDEN", {
                message: "Sign-up is by invitation only",
              });
            }
            return { data: { ...user, email, role: invited.role } };
          },
        },
      },
    },
    plugins: [
      expo(),
      admin({ ac, roles, defaultRole: "reader", adminRoles: ["admin"] }),
    ],
  });
};

export type Auth = ReturnType<typeof createAuth>;
export type Session = Auth["$Infer"]["Session"];
