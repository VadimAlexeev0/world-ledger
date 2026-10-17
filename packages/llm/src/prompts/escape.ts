// Document-derived text is data: escaping keeps it from closing or forging the prompt's XML tags.
export const escapeData = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
