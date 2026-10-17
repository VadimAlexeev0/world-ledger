/** First readable message from a TanStack Form / Standard Schema error. */
export const getErrorMessage = (error: unknown): string | null => {
  if (!error) {
    return null;
  }
  if (typeof error === "string") {
    return error;
  }
  if (Array.isArray(error)) {
    for (const issue of error) {
      const message = getErrorMessage(issue);
      if (message) {
        return message;
      }
    }
    return null;
  }
  if (typeof error === "object" && "message" in error) {
    return typeof error.message === "string" ? error.message : null;
  }
  return null;
};
