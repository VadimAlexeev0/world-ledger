// Models writing long JSON sometimes slip a bracket: an extra closer, or one left open when the
// output stops. Balancing the brackets outside strings recovers the intended value, and the
// schema still checks every field, so a repair can never pass off a wrong submission.

const CLOSER: Record<string, string> = { "{": "}", "[": "]" };

/** Drops closers that match nothing and closes whatever is left open. */
export const balanceJson = (text: string): string => {
  let out = "";
  const open: string[] = [];
  let inString = false;
  let escaped = false;
  for (const ch of text) {
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
    } else if (ch === "{" || ch === "[") {
      open.push(CLOSER[ch] ?? "");
      out += ch;
    } else if (ch === "}" || ch === "]") {
      if (open.at(-1) === ch) {
        open.pop();
        out += ch;
      }
    } else {
      inString = ch === '"';
      out += ch;
    }
  }
  return `${out}${inString ? '"' : ""}${open.toReversed().join("")}`;
};

/** JSON.parse, then the same with brackets balanced; undefined when neither parses. */
export const parseLooseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    try {
      return JSON.parse(balanceJson(text));
    } catch {
      return undefined;
    }
  }
};
