import "server-only";
import { verifyLineIdToken } from "./line-id-token.ts";

declare const customerPrincipalBrand: unique symbol;
export type CustomerPrincipal = { readonly [customerPrincipalBrand]: true };

const issuedCustomerPrincipals = new WeakMap<CustomerPrincipal, string>();
const LOCAL_IDENTITIES = new Map([
  ["cq03-local-a", "cq03-fixture-a"],
  ["cq03-local-b", "cq03-fixture-b"],
  ["cq03-local-c", "cq03-fixture-c"],
]);

export function getLocalCustomerToken(): string | null {
  return process.env.NODE_ENV === "development" &&
    process.env.CQ03_LOCAL_CUSTOMER === "1"
    ? "cq03-local-a"
    : null;
}

export async function verifyCustomer(
  token: string | undefined,
  verifyToken = verifyLineIdToken,
): Promise<
  | { status: "verified"; customer: CustomerPrincipal }
  | { status: "invalid" | "unavailable" }
> {
  if (!token) return { status: "invalid" };
  const isLocal = Boolean(getLocalCustomerToken());
  const channelId = process.env.LINE_LOGIN_CHANNEL_ID;
  if (!isLocal && !channelId) return { status: "unavailable" };
  const localIdentity = isLocal ? LOCAL_IDENTITIES.get(token) : undefined;
  const verified = isLocal
    ? localIdentity
      ? { status: "verified" as const, lineUserId: localIdentity }
      : { status: "invalid" as const }
    : await verifyToken(token, channelId ?? "");
  if (verified.status !== "verified") return { status: verified.status };

  const principal = Object.freeze({}) as CustomerPrincipal;
  issuedCustomerPrincipals.set(principal, verified.lineUserId);
  return { status: "verified", customer: principal };
}

export function requireCustomerLineUserId(
  principal: CustomerPrincipal,
): string {
  const lineUserId = issuedCustomerPrincipals.get(principal);
  if (!lineUserId) throw new Error("A verified customer principal is required");
  return lineUserId;
}
