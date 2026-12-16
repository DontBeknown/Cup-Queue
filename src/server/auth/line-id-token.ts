import "server-only";

type VerificationResult =
  | { status: "verified"; lineUserId: string }
  | { status: "invalid" | "unavailable" };

const LINE_ISSUER = "https://access.line.me";
const LINE_USER_ID_PATTERN = /^U[0-9a-f]{32}$/;

export async function verifyLineIdToken(
  idToken: string,
  channelId: string,
  request: typeof fetch = fetch,
): Promise<VerificationResult> {
  try {
    const response = await request("https://api.line.me/oauth2/v2.1/verify", {
      method: "POST",
      body: new URLSearchParams({ id_token: idToken, client_id: channelId }),
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (response.status === 400) {
      return { status: "invalid" };
    }
    if (!response.ok) {
      return { status: "unavailable" };
    }

    const claims: unknown = await response.json();
    if (
      typeof claims !== "object" ||
      claims === null ||
      !("iss" in claims) ||
      typeof claims.iss !== "string" ||
      !("aud" in claims) ||
      typeof claims.aud !== "string" ||
      !("sub" in claims) ||
      typeof claims.sub !== "string" ||
      !LINE_USER_ID_PATTERN.test(claims.sub) ||
      !("exp" in claims) ||
      typeof claims.exp !== "number" ||
      !Number.isSafeInteger(claims.exp)
    ) {
      return { status: "unavailable" };
    }
    if (
      claims.iss !== LINE_ISSUER ||
      claims.aud !== channelId ||
      claims.exp * 1000 <= Date.now()
    ) {
      return { status: "invalid" };
    }
    return { status: "verified", lineUserId: claims.sub };
  } catch {
    return { status: "unavailable" };
  }
}
