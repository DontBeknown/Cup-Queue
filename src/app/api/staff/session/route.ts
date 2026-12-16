import { NextRequest, NextResponse } from "next/server";
import {
  createStaffSession,
  endStaffSession,
  getAppOrigin,
  STAFF_PASSWORD_MAX_LENGTH,
  STAFF_SESSION_COOKIE,
  STAFF_SESSION_LIFETIME_SECONDS,
  STAFF_USERNAME_MAX_LENGTH,
} from "../../../../server/auth/staff-session";

function respondWithError(status: number, code: string) {
  return NextResponse.json(
    { error: { code } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function respondWithCookie(origin: URL, token?: string) {
  const response = new NextResponse(null, {
    status: 204,
    headers: { "Cache-Control": "no-store" },
  });
  response.cookies.set(STAFF_SESSION_COOKIE, token ?? "", {
    httpOnly: true,
    secure: origin.protocol === "https:",
    sameSite: "lax",
    path: "/",
    maxAge: token ? STAFF_SESSION_LIFETIME_SECONDS : 0,
  });
  return response;
}

function readCredentials(body: unknown) {
  if (
    typeof body !== "object" ||
    body === null ||
    !("username" in body) ||
    typeof body.username !== "string" ||
    body.username.length === 0 ||
    body.username.length > STAFF_USERNAME_MAX_LENGTH ||
    !("password" in body) ||
    typeof body.password !== "string" ||
    body.password.length === 0 ||
    body.password.length > STAFF_PASSWORD_MAX_LENGTH
  ) {
    return null;
  }
  return { username: body.username, password: body.password };
}

function respondWithFailure(error: unknown) {
  if (
    error instanceof Error &&
    (("code" in error &&
      typeof error.code === "string" &&
      /^(08\w{3}|57P0[123]|53300|57014|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND)$/.test(
        error.code,
      )) ||
      /timeout|connection terminated/i.test(error.message))
  ) {
    return respondWithError(503, "temporarily_unavailable");
  }
  console.error("The staff session request failed.");
  return respondWithError(500, "internal_error");
}

export async function POST(request: NextRequest) {
  try {
    const origin = getAppOrigin();
    if (request.headers.get("origin") !== origin.origin) {
      return respondWithError(403, "origin_not_allowed");
    }
    const mediaType = request.headers.get("content-type")?.split(";")[0];
    if (mediaType?.trim().toLowerCase() !== "application/json") {
      return respondWithError(415, "unsupported_media_type");
    }
    const credentials = readCredentials(await request.json().catch(() => null));
    if (!credentials) {
      return respondWithError(400, "invalid_request");
    }

    const result = await createStaffSession(
      credentials,
      request.cookies.get(STAFF_SESSION_COOKIE)?.value,
    );
    switch (result.status) {
      case "signed_in":
        return respondWithCookie(origin, result.token);
      case "invalid_credentials":
        return respondWithError(401, result.status);
      case "rate_limited":
        return respondWithError(429, result.status);
    }
  } catch (error) {
    return respondWithFailure(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const origin = getAppOrigin();
    if (request.headers.get("origin") !== origin.origin) {
      return respondWithError(403, "origin_not_allowed");
    }
    const reader = request.body?.getReader();
    if (reader && !(await reader.read()).done) {
      await reader.cancel();
      return respondWithError(400, "invalid_request");
    }

    await endStaffSession(request.cookies.get(STAFF_SESSION_COOKIE)?.value);
    return respondWithCookie(origin);
  } catch (error) {
    return respondWithFailure(error);
  }
}
