/** A model request that failed after retries; the caller's step may try again later. */
export class ModelError extends Error {
  override name = "ModelError";
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
