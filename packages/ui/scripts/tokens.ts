// Writes src/tokens/tokens.css from the token TypeScript. The tokens test fails while the two
// disagree, so run this after changing a token (the formatter may then rewrap long values).
//
// usage: pnpm --filter @world-ledger/ui tokens
import { writeFileSync } from "node:fs";
import path from "node:path";

import { tokensCss } from "../src/tokens/css";

const file = path.join(
  import.meta.dirname,
  "..",
  "src",
  "tokens",
  "tokens.css"
);
writeFileSync(file, tokensCss());
console.log(`wrote ${file}`);
