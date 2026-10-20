import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import react from "ultracite/oxlint/react";
import tanstack from "ultracite/oxlint/tanstack";

export default defineConfig({
  extends: [core, react, tanstack],
  ignorePatterns: [
    ...core.ignorePatterns,
    // Expo loads these configs as CommonJS.
    "apps/native/babel.config.js",
    "apps/native/metro.config.js",
  ],
  overrides: [
    {
      // QA and trial scripts work through pages and documents one after another and report on the
      // console.
      files: [
        "packages/qa/src/**",
        "packages/agent/scripts/**",
        "packages/agent/bench/**",
        "apps/pipeline/scripts/**",
      ],
      rules: {
        "no-await-in-loop": "off",
        "no-console": "off",
      },
    },
    {
      // Alchemy's Effect API: Effect.gen takes an anonymous generator and Effect.map is not Array#map.
      files: ["packages/infra/alchemy.run.ts"],
      rules: {
        "func-names": "off",
        "unicorn/no-array-method-this-argument": "off",
      },
    },
  ],
});
