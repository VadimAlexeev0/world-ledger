const RANDOM_CHARS = 10;

// Prefixed, time-sortable IDs: the prefix names the record type in logs and URLs.
export const newId = (prefix: string): string => {
  const time = Date.now().toString(36).padStart(9, "0");
  const random = crypto.randomUUID().replaceAll("-", "").slice(0, RANDOM_CHARS);
  return `${prefix}_${time}${random}`;
};
