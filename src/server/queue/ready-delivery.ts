import "server-only";

import type { StaffPickup } from "../../domain/pickup/staff-pickup.ts";
import { getDatabasePool } from "../db/connection.ts";
import {
  claimNotification,
  finishNotification,
  lockNotification,
  readStaffPickup,
  type SavedNotification,
  type SavedPickup,
} from "../db/staff-pickups.ts";
import { inTransaction } from "../db/transaction.ts";
import type { LinePush, LinePushOutcome } from "../line/ready-push.ts";

const RETRY_WINDOW_MS = 24 * 60 * 60 * 1000;
const SEND_LEASE_MS = 30_000;
const SEND_TIMEOUT_MS = 5_000;

type RetryConflict =
  | "pickup_not_ready"
  | "notification_unavailable"
  | "notification_in_flight"
  | "notification_failed"
  | "retry_window_closed";
type DeliveryResult = "attempted" | "accepted" | "not_found" | RetryConflict;

function hasValidLease(row: SavedNotification, at: Date) {
  return row.sendLeaseUntil !== null && row.sendLeaseUntil > at;
}

function hasClosedWindow(row: SavedNotification, at: Date) {
  return (
    row.firstAttemptAt !== null &&
    at.getTime() - row.firstAttemptAt.getTime() >= RETRY_WINDOW_MS
  );
}

export function describeNotification(
  pickup: SavedPickup,
  row: SavedNotification | undefined,
  at: Date,
): StaffPickup["notification"] {
  if (!row) return null;
  if (row.status === "accepted" || row.status === "failed")
    return { state: row.status, canRetry: false };
  if (hasValidLease(row, at)) return { state: "sending", canRetry: false };
  if (hasClosedWindow(row, at))
    return { state: "retry_window_closed", canRetry: false };
  const state =
    row.sendLeaseUntil ||
    row.lastFailureKind === "unknown" ||
    (row.status === "pending" && row.firstAttemptAt !== null)
      ? "unknown"
      : row.status;
  return { state, canRetry: pickup.status === "ready" };
}

function checkEligibility(
  pickup: SavedPickup,
  row: SavedNotification | null,
  at: Date,
) {
  if (pickup.status !== "ready") return "pickup_not_ready";
  if (!row) return "notification_unavailable";
  if (row.status === "accepted") return "accepted";
  if (row.status === "failed") return "notification_failed";
  if (hasValidLease(row, at)) return "notification_in_flight";
  if (hasClosedWindow(row, at)) return "retry_window_closed";
  return "eligible";
}

async function sendBounded(
  push: LinePush,
  lease: SavedNotification,
  timeoutMs: number,
) {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<LinePushOutcome>((resolve) => {
    timeout = setTimeout(() => {
      resolve("unknown");
      controller.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      push(
        {
          recipient: lease.recipient,
          message: lease.message,
          retryKey: lease.retryKey,
        },
        controller.signal,
      ),
      expired,
    ]);
  } catch {
    return "unknown";
  } finally {
    clearTimeout(timeout);
  }
}

export async function deliverReadyNotification(
  pickupId: string,
  isInitial: boolean,
  now: () => Date,
  push: LinePush,
): Promise<DeliveryResult> {
  const lease = await inTransaction(async (db) => {
    const pickup = await readStaffPickup(db, pickupId, true);
    if (!pickup) return "not_found";
    if (pickup.status !== "ready") return "pickup_not_ready";
    const notification = await lockNotification(db, pickupId);
    const at = now();
    const eligibility = checkEligibility(pickup, notification, at);
    if (eligibility !== "eligible") return eligibility;
    if (isInitial && notification?.attemptCount !== 0)
      return "notification_unavailable";

    return claimNotification(
      db,
      pickupId,
      at,
      new Date(at.getTime() + SEND_LEASE_MS),
    );
  });
  if (typeof lease === "string") return lease;

  const at = now();
  const db = getDatabasePool();
  if (hasClosedWindow(lease, at)) {
    await finishNotification(db, lease);
    return "retry_window_closed";
  }
  const remainingLeaseMs =
    (lease.sendLeaseUntil?.getTime() ?? 0) - at.getTime();
  if (remainingLeaseMs <= 0) {
    await finishNotification(db, lease);
    // Use current eligibility if another request acquired or completed the send.
    return inTransaction(async (client) => {
      const pickup = await readStaffPickup(client, pickupId, true);
      if (!pickup) return "not_found";
      const row = await lockNotification(client, pickupId);
      const eligibility = checkEligibility(pickup, row, now());
      return eligibility === "eligible"
        ? "notification_unavailable"
        : eligibility;
    });
  }

  const result = await sendBounded(
    push,
    lease,
    Math.min(SEND_TIMEOUT_MS, remainingLeaseMs),
  );
  try {
    await finishNotification(db, lease, result);
  } catch {
    // The committed lease supports recovery if the write of the result is interrupted.
    console.error("The Ready notification result could not be saved.");
  }
  return "attempted";
}
