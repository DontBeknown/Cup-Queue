import "server-only";

import { randomUUID } from "node:crypto";
import { shouldExpirePickup } from "../../domain/pickup/expiration.ts";
import {
  evaluateAction,
  formatPickupNumber,
  getNextAction,
  type PickupAction,
  type StaffPickup,
} from "../../domain/pickup/staff-pickup.ts";
import {
  requireCustomerLineUserId,
  type CustomerPrincipal,
} from "../auth/customer-principal.ts";
import { getDatabasePool } from "../db/connection.ts";
import {
  isStaffAuthorized,
  type StaffPrincipal,
} from "../auth/staff-session.ts";
import {
  findDatedPickups,
  insertNotification,
  listOpen,
  readNotifications,
  readStaffPickup,
  savePickupStatus,
  type SavedPickup,
} from "../db/staff-pickups.ts";
import { inTransaction } from "../db/transaction.ts";
import { pushReadyMessage, type LinePush } from "../line/ready-push.ts";
import {
  deliverReadyNotification,
  describeNotification,
} from "./ready-delivery.ts";
import {
  allocatePickupNumber,
  expireWaitingTicket,
  insertWaitingTicket,
  lockCustomerClaims,
  readOpenTicket,
  readOwnedTicket,
} from "../db/customer-pickups.ts";

const CAFE_TIME_ZONE = "Asia/Bangkok";
const CAFE_DATE_FORMAT = new Intl.DateTimeFormat("sv-SE", {
  timeZone: CAFE_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export class StaffAuthorizationError extends Error {
  name = "StaffAuthorizationError";
}

async function requireStaff(staff: StaffPrincipal) {
  if (!(await isStaffAuthorized(staff))) throw new StaffAuthorizationError();
}

export function createPickupQueue({
  now = () => new Date(),
  push = pushReadyMessage,
}: { now?: () => Date; push?: LinePush } = {}) {
  async function toStaffRows(
    rows: SavedPickup[],
    at = now(),
  ): Promise<StaffPickup[]> {
    if (!rows.length) return [];
    const notifications = await readNotifications(
      getDatabasePool(),
      rows.map((row) => row.pickupId),
    );
    const cafeDate = CAFE_DATE_FORMAT.format(at);
    return rows.map((row) => ({
      pickupId: row.pickupId,
      issueDate: row.issueDate,
      pickupNumber: row.pickupNumber,
      status: row.status,
      activatedAt: row.activatedAt,
      nextAction: getNextAction(row, cafeDate),
      notification: describeNotification(
        row,
        notifications.get(row.pickupId),
        at,
      ),
    }));
  }

  async function readCurrentPickup(pickupId: string) {
    let row = await readStaffPickup(getDatabasePool(), pickupId);
    if (row && shouldExpirePickup(row, CAFE_DATE_FORMAT.format(now()))) {
      row = await inTransaction(async (db) => {
        const current = await readStaffPickup(db, pickupId, true);
        const at = now();
        return current &&
          shouldExpirePickup(current, CAFE_DATE_FORMAT.format(at))
          ? savePickupStatus(db, pickupId, "expired", at)
          : current;
      });
    }
    return row;
  }

  return {
    async claimOrReopen(customer: CustomerPrincipal) {
      const lineUserId = requireCustomerLineUserId(customer);
      return inTransaction(async (client) => {
        await lockCustomerClaims(client, lineUserId);
        const issuedAt = now();
        const issueDate = CAFE_DATE_FORMAT.format(issuedAt);
        let existing = await readOpenTicket(client, lineUserId);
        if (existing && shouldExpirePickup(existing, issueDate)) {
          const expired = await expireWaitingTicket(
            client,
            lineUserId,
            existing.pickupId,
            issueDate,
          );
          existing = expired ? null : await readOpenTicket(client, lineUserId);
        }
        if (existing) {
          return { ticket: existing, isCreated: false };
        }

        const pickupNumber = await allocatePickupNumber(client, issueDate);
        const ticket = await insertWaitingTicket(client, {
          pickupId: randomUUID(),
          issueDate,
          pickupNumber,
          lineUserId,
          issuedAt,
        });
        return { ticket, isCreated: true };
      });
    },

    async getOwnedTicket(customer: CustomerPrincipal, pickupId: string) {
      const lineUserId = requireCustomerLineUserId(customer);
      const db = getDatabasePool();
      const ticket = await readOwnedTicket(db, lineUserId, pickupId);
      if (!ticket) return null;

      const cafeDate = CAFE_DATE_FORMAT.format(now());
      if (!shouldExpirePickup(ticket, cafeDate)) return ticket;

      const expired = await expireWaitingTicket(
        db,
        lineUserId,
        pickupId,
        cafeDate,
      );
      return expired ?? readOwnedTicket(db, lineUserId, pickupId);
    },

    async listOpenPickups(staff: StaffPrincipal) {
      await requireStaff(staff);
      const at = now();
      const rows = await listOpen(
        getDatabasePool(),
        CAFE_DATE_FORMAT.format(at),
      );
      return toStaffRows(rows, at);
    },

    async findPickups(staff: StaffPrincipal, pickupNumber: number) {
      await requireStaff(staff);
      const cafeDate = CAFE_DATE_FORMAT.format(now());
      const matches = await findDatedPickups(
        getDatabasePool(),
        pickupNumber,
        cafeDate,
      );
      const current = await Promise.all(
        matches.map((row) =>
          shouldExpirePickup(row, cafeDate)
            ? readCurrentPickup(row.pickupId)
            : row,
        ),
      );
      return toStaffRows(current.filter((row) => row !== null));
    },

    async getPickup(staff: StaffPrincipal, pickupId: string) {
      await requireStaff(staff);
      const row = await readCurrentPickup(pickupId);
      return row ? (await toStaffRows([row]))[0] : null;
    },

    async applyPickupAction(
      staff: StaffPrincipal,
      pickupId: string,
      action: PickupAction,
    ) {
      await requireStaff(staff);
      const saved = await inTransaction(async (db) => {
        let row = await readStaffPickup(db, pickupId, true);
        if (!row) return null;
        const at = now();
        const cafeDate = CAFE_DATE_FORMAT.format(at);
        if (shouldExpirePickup(row, cafeDate)) {
          row = await savePickupStatus(db, pickupId, "expired", at);
        }
        const decision = evaluateAction(row, action, cafeDate);
        if (decision.outcome !== "applied")
          return { row, outcome: decision.outcome };

        row = await savePickupStatus(db, pickupId, decision.status, at);
        if (action === "mark_ready") {
          await insertNotification(
            db,
            pickupId,
            {
              recipient: row.lineUserId,
              message: `ออเดอร์ ${formatPickupNumber(row.pickupNumber)} พร้อมรับที่เคาน์เตอร์แล้ว`,
              retryKey: randomUUID(),
            },
            at,
          );
        }
        return { row, outcome: decision.outcome };
      });
      if (!saved) return null;

      let row = saved.row;
      if (saved.outcome === "applied" && action === "mark_ready") {
        try {
          await deliverReadyNotification(pickupId, true, now, push);
          row = (await readCurrentPickup(pickupId)) ?? row;
        } catch {
          console.error(
            "The initial Ready notification could not be attempted.",
          );
        }
      }
      const [pickup] = await toStaffRows([row]);
      return { pickup, outcome: saved.outcome };
    },

    async retryReadyNotification(staff: StaffPrincipal, pickupId: string) {
      await requireStaff(staff);
      const result = await deliverReadyNotification(pickupId, false, now, push);
      if (result === "not_found") return null;
      const row = await readCurrentPickup(pickupId);
      if (!row) return null;
      const [pickup] = await toStaffRows([row]);
      return {
        pickup,
        conflict:
          result === "attempted" || result === "accepted" ? null : result,
      };
    },
  };
}

export const pickupQueue = createPickupQueue();
