import "server-only";

import type { Pool, PoolClient } from "pg";
import type { PickupStatus } from "../../domain/pickup/customer-ticket.ts";
import type { LinePushOutcome, ReadyMessage } from "../line/ready-push.ts";

type Database = Pool | PoolClient;
type PickupRow = {
  id: string;
  issue_date: string;
  number: number;
  status: PickupStatus;
  activated_at: Date | null;
  line_user_id: string;
};
type NotificationRow = {
  pickup_id: string;
  recipient_line_user_id: string;
  message: string;
  retry_key: string;
  status: "pending" | "retryable" | "accepted" | "failed";
  first_attempt_at: Date | null;
  send_lease_until: Date | null;
  attempt_count: number;
  last_failure_kind: "temporary" | "unknown" | "permanent" | null;
};

const PICKUP_COLUMNS =
  "id, to_char(issue_date, 'YYYY-MM-DD') AS issue_date, number, status, activated_at, line_user_id";
const ACTIVE_STATUSES = "('new', 'preparing', 'ready')";

function mapPickup(row: PickupRow) {
  return {
    pickupId: row.id,
    issueDate: row.issue_date,
    pickupNumber: row.number,
    status: row.status,
    activatedAt: row.activated_at?.toISOString() ?? null,
    lineUserId: row.line_user_id,
  };
}

function mapNotification(row: NotificationRow) {
  return {
    pickupId: row.pickup_id,
    recipient: row.recipient_line_user_id,
    message: row.message,
    retryKey: row.retry_key,
    status: row.status,
    firstAttemptAt: row.first_attempt_at,
    sendLeaseUntil: row.send_lease_until,
    attemptCount: row.attempt_count,
    lastFailureKind: row.last_failure_kind,
  };
}

export type SavedPickup = ReturnType<typeof mapPickup>;
export type SavedNotification = ReturnType<typeof mapNotification>;

export async function readStaffPickup(
  db: Database,
  pickupId: string,
  lock = false,
) {
  const {
    rows: [row],
  } = await db.query<PickupRow>(
    `SELECT ${PICKUP_COLUMNS} FROM pickup_number WHERE id = $1 ${lock ? "FOR UPDATE" : ""}`,
    [pickupId],
  );
  return row ? mapPickup(row) : null;
}

export async function listOpen(db: Database, cafeDate: string) {
  const { rows } = await db.query<PickupRow>(
    `SELECT ${PICKUP_COLUMNS} FROM pickup_number
     WHERE (issue_date = $1::date AND status = 'waiting_for_activation')
        OR status IN ${ACTIVE_STATUSES}
     ORDER BY activated_at NULLS FIRST,
       CASE WHEN activated_at IS NULL THEN number END, id`,
    [cafeDate],
  );
  return rows.map(mapPickup);
}

export async function findDatedPickups(
  db: Database,
  number: number,
  cafeDate: string,
) {
  const { rows } = await db.query<PickupRow>(
    `SELECT ${PICKUP_COLUMNS} FROM pickup_number
     WHERE number = $1 AND (issue_date BETWEEN $2::date - 1 AND $2::date OR (issue_date < $2::date AND status IN ${ACTIVE_STATUSES}))
     ORDER BY issue_date DESC`,
    [number, cafeDate],
  );
  return rows.map(mapPickup);
}

export async function savePickupStatus(
  db: Database,
  pickupId: string,
  status: PickupStatus,
  at: Date,
) {
  const {
    rows: [row],
  } = await db.query<PickupRow>(
    `UPDATE pickup_number SET status = $2,
       activated_at = CASE WHEN $2 = 'new' THEN $3::timestamptz ELSE activated_at END
     WHERE id = $1 RETURNING ${PICKUP_COLUMNS}`,
    [pickupId, status, at],
  );
  return mapPickup(row);
}

export async function readNotifications(db: Database, pickupIds: string[]) {
  const { rows } = await db.query<NotificationRow>(
    "SELECT * FROM ready_notification WHERE pickup_id = ANY($1::uuid[])",
    [pickupIds],
  );
  return new Map(rows.map((row) => [row.pickup_id, mapNotification(row)]));
}

export async function lockNotification(db: PoolClient, pickupId: string) {
  const {
    rows: [row],
  } = await db.query<NotificationRow>(
    "SELECT * FROM ready_notification WHERE pickup_id = $1 FOR UPDATE",
    [pickupId],
  );
  return row ? mapNotification(row) : null;
}

export async function insertNotification(
  db: PoolClient,
  pickupId: string,
  payload: ReadyMessage,
  at: Date,
) {
  await db.query(
    `INSERT INTO ready_notification (pickup_id, recipient_line_user_id, message, retry_key, status, created_at)
     VALUES ($1, $2, $3, $4, 'pending', $5)`,
    [pickupId, payload.recipient, payload.message, payload.retryKey, at],
  );
}

export async function claimNotification(
  db: PoolClient,
  pickupId: string,
  at: Date,
  until: Date,
) {
  const {
    rows: [row],
  } = await db.query<NotificationRow>(
    `UPDATE ready_notification SET first_attempt_at = COALESCE(first_attempt_at, $2),
       send_lease_until = $3, attempt_count = attempt_count + 1
     WHERE pickup_id = $1 RETURNING *`,
    [pickupId, at, until],
  );
  return mapNotification(row);
}

export async function finishNotification(
  db: Database,
  lease: SavedNotification,
  outcome?: LinePushOutcome,
) {
  const status =
    outcome === "accepted" || outcome === "prior_acceptance"
      ? "accepted"
      : outcome === "permanent"
        ? "failed"
        : "retryable";
  await db.query(
    `UPDATE ready_notification SET send_lease_until = NULL,
       status = CASE WHEN $3::text IS NULL THEN status ELSE $3 END,
       last_failure_kind = CASE WHEN $3::text IS NULL THEN last_failure_kind ELSE $4 END
     WHERE pickup_id = $1 AND attempt_count = $2 AND send_lease_until IS NOT NULL`,
    [
      lease.pickupId,
      lease.attemptCount,
      outcome ? status : null,
      outcome === "temporary" ||
      outcome === "unknown" ||
      outcome === "permanent"
        ? outcome
        : null,
    ],
  );
}
