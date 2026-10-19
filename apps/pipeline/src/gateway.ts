// How much of a logged request and response the console shows; the gateway keeps a head of each.
const HEAD_CHARS = 20_000;

const plain = (
  metadata: Record<string, number | string | boolean | null | bigint> = {}
) =>
  Object.fromEntries(
    Object.entries(metadata).map(([key, value]) => [
      key,
      typeof value === "bigint" ? value.toString() : value,
    ])
  );

/**
 * What AI Gateway logged of one model request: its status, timing, the gateway's own cost and
 * token counts, and the head of the prompt and response. Null when the log is gone or never
 * existed (a local mock, a call that bypassed the gateway).
 */
export const gatewayLog = async (env: Env, body: Record<string, unknown>) => {
  const { logId } = body;
  if (typeof logId !== "string" || logId.length === 0) {
    return null;
  }
  try {
    const log = await env.AI.gateway(env.AI_GATEWAY_ID).getLog(logId);
    return {
      id: log.id,
      provider: log.provider,
      model: log.model,
      path: log.path,
      status: log.status_code,
      success: log.success,
      cached: log.cached,
      durationMs: log.duration,
      tokensIn: log.tokens_in ?? null,
      tokensOut: log.tokens_out ?? null,
      costUsd: log.cost ?? null,
      metadata: plain(log.metadata),
      requestSize: log.request_size,
      requestHead: log.request_head?.slice(0, HEAD_CHARS) ?? null,
      requestComplete: log.request_head_complete,
      responseSize: log.response_size,
      responseHead: log.response_head?.slice(0, HEAD_CHARS) ?? null,
      responseComplete: log.response_head_complete,
      createdAt: new Date(log.created_at).toISOString(),
    };
  } catch {
    return null;
  }
};

export type GatewayLog = NonNullable<Awaited<ReturnType<typeof gatewayLog>>>;
