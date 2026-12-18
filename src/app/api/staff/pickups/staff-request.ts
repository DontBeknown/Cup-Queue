import type { NextRequest } from "next/server";
import {
  getAppOrigin,
  STAFF_SESSION_COOKIE,
  verifyStaff,
  type StaffPrincipal,
} from "../../../../server/auth/staff-session";
import { StaffAuthorizationError } from "../../../../server/queue/pickup-queue";

export function staffJson(body: object, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export function staffError(status: number, code: string) {
  return staffJson({ error: { code } }, status);
}

export async function withStaff(
  request: NextRequest,
  handle: (staff: StaffPrincipal) => Promise<Response>,
) {
  try {
    if (
      request.method !== "GET" &&
      request.headers.get("origin") !== getAppOrigin().origin
    ) {
      return staffError(403, "origin_not_allowed");
    }
    const staff = await verifyStaff(
      request.cookies.get(STAFF_SESSION_COOKIE)?.value,
    );
    if (!staff) return staffError(401, "unauthenticated");
    return await handle(staff);
  } catch (error) {
    if (error instanceof StaffAuthorizationError)
      return staffError(401, "unauthenticated");
    if (
      error instanceof Error &&
      (("code" in error &&
        typeof error.code === "string" &&
        /^(08\w{3}|57P0[123]|53300|57014|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND)$/.test(
          error.code,
        )) ||
        /timeout|connection terminated/i.test(error.message))
    )
      return staffError(503, "temporarily_unavailable");
    console.error("The staff pickup request failed.");
    return staffError(500, "internal_error");
  }
}
