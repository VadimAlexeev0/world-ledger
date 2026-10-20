// Source text is escaped before it goes into a prompt, so it cannot open or close the prompt's tags.
export const escape = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
