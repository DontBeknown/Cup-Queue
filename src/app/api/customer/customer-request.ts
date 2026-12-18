import { verifyCustomer } from "../../../server/auth/customer-principal";

export function readCustomerPrincipal(request: Request) {
  const authorization = request.headers.get("authorization");
  return verifyCustomer(authorization?.match(/^Bearer +([^\s,]+)$/i)?.[1]);
}

export function respondWithCustomerAuthError(
  status: "invalid" | "unavailable",
) {
  return status === "invalid"
    ? respondWithCustomerError(401, "unauthenticated")
    : respondWithCustomerError(503, "temporarily_unavailable");
}

export function respondWithCustomerJson(
  body: object,
  status: number,
  location?: string,
) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (location) headers.set("Location", location);
  return Response.json(body, { status, headers });
}

export function respondWithCustomerError(status: number, code: string) {
  return respondWithCustomerJson({ error: { code } }, status);
}

export function respondWithCustomerFailure(error: unknown) {
  if (
    error instanceof Error &&
    (("code" in error &&
      typeof error.code === "string" &&
      /^(08\w{3}|57P0[123]|53300|57014|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND)$/.test(
        error.code,
      )) ||
      /timeout|connection terminated/i.test(error.message))
  ) {
    return respondWithCustomerError(503, "temporarily_unavailable");
  }
  console.error("The customer pickup request failed.");
  return respondWithCustomerError(500, "internal_error");
}
