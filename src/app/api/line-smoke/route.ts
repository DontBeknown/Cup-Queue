import { createHash, timingSafeEqual } from "node:crypto";
import { verifyLineIdToken } from "../../../server/auth/line-id-token";
import { sendTestPush } from "../../../server/line/send-test-push";

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function respond(status: number, result: string) {
  return Response.json(
    { status: result },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    },
  );
}

function hash(value: string) {
  return createHash("sha256").update(value).digest();
}

export async function POST(request: Request) {
  const channelId = process.env.LINE_LOGIN_CHANNEL_ID;
  const accessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  const smokeCode = process.env.LINE_SMOKE_CODE;
  if (!channelId || !accessToken || !smokeCode || smokeCode.length < 32) {
    return respond(503, "unavailable");
  }

  const idToken = /^Bearer ([A-Za-z0-9_.-]+)$/.exec(
    request.headers.get("Authorization") ?? "",
  )?.[1];
  if (!idToken) {
    return respond(401, "invalid_identity");
  }

  const body: unknown = await request.json().catch(() => null);
  if (
    typeof body !== "object" ||
    body === null ||
    !("code" in body) ||
    typeof body.code !== "string" ||
    body.code.length > 128 ||
    !("retryKey" in body) ||
    typeof body.retryKey !== "string" ||
    !UUID_V4.test(body.retryKey)
  ) {
    return respond(400, "invalid_request");
  }
  if (!timingSafeEqual(hash(body.code), hash(smokeCode))) {
    return respond(403, "invalid_code");
  }

  const identity = await verifyLineIdToken(idToken, channelId);
  if (identity.status === "invalid") {
    return respond(401, "invalid_identity");
  }
  if (identity.status !== "verified") {
    return respond(503, "unavailable");
  }
  const isAccepted = await sendTestPush(
    identity.lineUserId,
    accessToken,
    body.retryKey,
  );
  return isAccepted ? respond(200, "accepted") : respond(502, "push_failed");
}
