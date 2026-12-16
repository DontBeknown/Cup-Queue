import "server-only";

import { getDatabasePool } from "./connection.ts";

const MAX_FAILED_ATTEMPTS = 5;
const SIGN_IN_WINDOW_SECONDS = 15 * 60;

type SignIn = {
  hasValidCredentials: boolean;
  tokenHash: string | null;
  previousTokenHash: string | null;
  lifetimeSeconds: number;
};

export async function recordStaffSignIn({
  hasValidCredentials,
  tokenHash,
  previousTokenHash,
  lifetimeSeconds,
}: SignIn): Promise<boolean> {
  // The singleton row serializes decisions across app instances. Only an
  // allowed successful attempt can replace the presented session.
  const result = await getDatabasePool().query<{ is_allowed: boolean }>(
    `WITH attempt AS (
      UPDATE staff_sign_in_limit
      SET failed_attempts = CASE
            WHEN $1 THEN 0
            WHEN window_ends_at <= statement_timestamp() THEN 1
            ELSE failed_attempts + 1
          END,
          window_ends_at = CASE
            WHEN $1 THEN '-infinity'
            WHEN window_ends_at <= statement_timestamp()
              THEN statement_timestamp() + make_interval(secs => $3)
            ELSE window_ends_at
          END
      WHERE singleton
        AND (failed_attempts < $2 OR window_ends_at <= statement_timestamp())
      RETURNING singleton
    ), removed_sessions AS (
      DELETE FROM staff_session
      WHERE $1 AND EXISTS (SELECT 1 FROM attempt)
        AND (token_hash = $5 OR expires_at <= statement_timestamp())
    ), created_session AS (
      INSERT INTO staff_session (token_hash, expires_at)
      SELECT $4, statement_timestamp() + make_interval(secs => $6)
      FROM attempt WHERE $1
    )
    SELECT EXISTS (SELECT 1 FROM attempt) AS is_allowed`,
    [
      hasValidCredentials,
      MAX_FAILED_ATTEMPTS,
      SIGN_IN_WINDOW_SECONDS,
      tokenHash,
      previousTokenHash,
      lifetimeSeconds,
    ],
  );
  return result.rows[0].is_allowed;
}

export async function hasActiveStaffSession(
  tokenHash: string,
): Promise<boolean> {
  const result = await getDatabasePool().query(
    `SELECT 1 FROM staff_session
    WHERE token_hash = $1 AND expires_at > statement_timestamp()`,
    [tokenHash],
  );
  return result.rows.length === 1;
}

export async function deleteStaffSession(tokenHash: string): Promise<void> {
  await getDatabasePool().query(
    "DELETE FROM staff_session WHERE token_hash = $1",
    [tokenHash],
  );
}
