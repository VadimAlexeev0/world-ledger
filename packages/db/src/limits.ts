// D1 binds at most 100 parameters per statement; lists bound with `in (...)` are split below that.
export const IN_LIST_CHUNK = 90;

export const chunk = <T>(
  items: readonly T[],
  size: number = IN_LIST_CHUNK
): T[][] => {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
};
