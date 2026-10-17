import { authClient } from "./auth-client";

export const useIsAdmin = (): boolean =>
  authClient.useSession().data?.user.role === "admin";
