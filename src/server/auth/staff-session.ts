import "server-only";

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  deleteStaffSession,
  hasActiveStaffSession,
  recordStaffSignIn,
} from "../db/staff-sessions.ts";

export const STAFF_SESSION_COOKIE = "cupqueue_staff_session";
export const STAFF_SESSION_LIFETIME_SECONDS = 8 * 60 * 60;
export const STAFF_USERNAME_MAX_LENGTH = 128;
export const STAFF_PASSWORD_MAX_LENGTH = 256;

type StaffCredentials = { username: string; password: string };
type SignInResult =
  | { status: "signed_in"; token: string }
  | { status: "invalid_credentials" | "rate_limited" };

declare const staffPrincipalBrand: unique symbol;
export type StaffPrincipal = { readonly [staffPrincipalBrand]: true };
const issuedStaffPrincipals = new WeakMap<StaffPrincipal, string>();

export function getAppOrigin(): URL {
  const value = process.env.APP_ORIGIN;
  const origin = URL.parse(value ?? "");
  if (
    !origin ||
    (origin.protocol !== "https:" && origin.protocol !== "http:") ||
    value !== origin.origin
  ) {
    throw new Error("APP_ORIGIN must be a canonical HTTP or HTTPS origin");
  }
  return origin;
}

function getTokenHash(token: string | undefined): string | null {
  return token && /^[A-Za-z0-9_-]{43}$/.test(token)
    ? createHash("sha256").update(token).digest("hex")
    : null;
}

function matchesCredential(value: string, expected: string) {
  const actualHash = createHash("sha256").update(value).digest();
  const expectedHash = createHash("sha256").update(expected).digest();
  return timingSafeEqual(actualHash, expectedHash);
}

export async function createStaffSession(
  credentials: StaffCredentials,
  previousToken: string | undefined,
): Promise<SignInResult> {
  const username = process.env.STAFF_USERNAME;
  const password = process.env.STAFF_PASSWORD;
  if (
    !username ||
    username.length > STAFF_USERNAME_MAX_LENGTH ||
    !password ||
    password.length > STAFF_PASSWORD_MAX_LENGTH
  ) {
    throw new Error("Valid STAFF_USERNAME and STAFF_PASSWORD are required");
  }

  const isUsernameValid = matchesCredential(credentials.username, username);
  const isPasswordValid = matchesCredential(credentials.password, password);
  const hasValidCredentials = isUsernameValid && isPasswordValid;
  const token = hasValidCredentials
    ? randomBytes(32).toString("base64url")
    : undefined;
  const isAllowed = await recordStaffSignIn({
    hasValidCredentials,
    tokenHash: getTokenHash(token),
    previousTokenHash: getTokenHash(previousToken),
    lifetimeSeconds: STAFF_SESSION_LIFETIME_SECONDS,
  });

  if (!isAllowed) {
    return { status: "rate_limited" };
  }
  return token
    ? { status: "signed_in", token }
    : { status: "invalid_credentials" };
}

export async function verifyStaff(
  token: string | undefined,
): Promise<StaffPrincipal | null> {
  const tokenHash = getTokenHash(token);
  if (!tokenHash || !(await hasActiveStaffSession(tokenHash))) {
    return null;
  }

  const principal = Object.freeze({}) as StaffPrincipal;
  issuedStaffPrincipals.set(principal, tokenHash);
  return principal;
}

export async function isStaffAuthorized(
  principal: StaffPrincipal,
): Promise<boolean> {
  const tokenHash = issuedStaffPrincipals.get(principal);
  return tokenHash ? hasActiveStaffSession(tokenHash) : false;
}

export async function endStaffSession(
  token: string | undefined,
): Promise<void> {
  const tokenHash = getTokenHash(token);
  if (tokenHash) {
    await deleteStaffSession(tokenHash);
  }
}
