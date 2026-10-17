import { expoClient } from "@better-auth/expo/client";
import { createAuthClient } from "better-auth/react";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";

import { ENV } from "../src/env";

const scheme = Constants.expoConfig?.scheme;
if (typeof scheme !== "string") {
  throw new TypeError("app.json must define a single URL scheme");
}

export const authClient = createAuthClient({
  baseURL: ENV.EXPO_PUBLIC_SERVER_URL,
  plugins: [
    expoClient({
      scheme,
      storagePrefix: scheme,
      // Must match the server's AUTH_COOKIE_PREFIX or the session cookie is ignored.
      cookiePrefix: ENV.EXPO_PUBLIC_AUTH_COOKIE_PREFIX,
      storage: SecureStore,
    }),
  ],
});
