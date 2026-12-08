/** The model declined or its output was filtered: final, since a resend would fail the same way. */
export class RefusalError extends Error {
  override name = "RefusalError";
}
