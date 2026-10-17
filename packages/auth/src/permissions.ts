import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements } from "better-auth/plugins/admin/access";

export const ac = createAccessControl({
  ...defaultStatements,
  ledger: ["read", "correct"],
  sources: ["read", "manage"],
});

export const roles = {
  reader: ac.newRole({ ledger: ["read"] }),
  admin: ac.newRole({
    ...adminAc.statements,
    ledger: ["read", "correct"],
    sources: ["read", "manage"],
  }),
};

export type Role = keyof typeof roles;
