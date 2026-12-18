import "server-only";

export type ReadyMessage = {
  recipient: string;
  message: string;
  retryKey: string;
};
export type LinePushOutcome =
  "accepted" | "prior_acceptance" | "temporary" | "unknown" | "permanent";
export type LinePush = (
  message: ReadyMessage,
  signal: AbortSignal,
) => Promise<LinePushOutcome>;

export async function pushToLine(
  payload: ReadyMessage,
  accessToken: string,
  signal: AbortSignal,
  request: typeof fetch = fetch,
): Promise<LinePushOutcome> {
  try {
    const response = await request("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "X-Line-Retry-Key": payload.retryKey,
      },
      body: JSON.stringify({
        to: payload.recipient,
        messages: [{ type: "text", text: payload.message }],
      }),
      signal,
    });
    if (response.ok) return "accepted";
    if (response.status === 409) {
      return response.headers.get("x-line-accepted-request-id")
        ? "prior_acceptance"
        : "unknown";
    }
    if (response.status === 429 || response.status >= 500) return "temporary";
    if (response.status === 408) return "unknown";
    return "permanent";
  } catch {
    return "unknown";
  }
}

export const pushReadyMessage: LinePush = (payload, signal) => {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  return token
    ? pushToLine(payload, token, signal)
    : Promise.resolve("permanent");
};
