import "server-only";

import type { Pool, PoolClient } from "pg";
import type {
  CustomerTicket,
  PickupStatus,
} from "../../domain/pickup/customer-ticket.ts";

type TicketRow = {
  id: string;
  issue_date: string;
  number: number;
  status: PickupStatus;
};

const TICKET_COLUMNS =
  "id, to_char(issue_date, 'YYYY-MM-DD') AS issue_date, number, status";

function mapTicket(row: TicketRow): CustomerTicket {
  return {
    pickupId: row.id,
    issueDate: row.issue_date,
    pickupNumber: row.number,
    status: row.status,
  };
}

export async function lockCustomerClaims(
  client: PoolClient,
  lineUserId: string,
) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
    lineUserId,
  ]);
}

export async function readOpenTicket(client: PoolClient, lineUserId: string) {
  const { rows } = await client.query<TicketRow>(
    `SELECT ${TICKET_COLUMNS} FROM pickup_number
     WHERE line_user_id = $1 AND status IN ('waiting_for_activation', 'new', 'preparing', 'ready')`,
    [lineUserId],
  );
  return rows[0] ? mapTicket(rows[0]) : null;
}

export async function allocatePickupNumber(
  client: PoolClient,
  issueDate: string,
) {
  const { rows } = await client.query<{ last_number: number }>(
    `INSERT INTO daily_pickup_counter (issue_date, last_number) VALUES ($1, 1)
     ON CONFLICT (issue_date) DO UPDATE SET last_number = daily_pickup_counter.last_number + 1
     RETURNING last_number`,
    [issueDate],
  );
  return rows[0].last_number;
}

export async function insertWaitingTicket(
  client: PoolClient,
  pickup: {
    pickupId: string;
    issueDate: string;
    pickupNumber: number;
    lineUserId: string;
    issuedAt: Date;
  },
) {
  const { rows } = await client.query<TicketRow>(
    `INSERT INTO pickup_number (id, issue_date, number, line_user_id, status, issued_at)
     VALUES ($1, $2, $3, $4, 'waiting_for_activation', $5)
     RETURNING ${TICKET_COLUMNS}`,
    [
      pickup.pickupId,
      pickup.issueDate,
      pickup.pickupNumber,
      pickup.lineUserId,
      pickup.issuedAt,
    ],
  );
  return mapTicket(rows[0]);
}

export async function readOwnedTicket(
  db: Pool,
  lineUserId: string,
  pickupId: string,
) {
  const { rows } = await db.query<TicketRow>(
    `SELECT ${TICKET_COLUMNS} FROM pickup_number WHERE line_user_id = $1 AND id = $2`,
    [lineUserId, pickupId],
  );
  return rows[0] ? mapTicket(rows[0]) : null;
}

export async function expireWaitingTicket(
  db: Pool | PoolClient,
  lineUserId: string,
  pickupId: string,
  cafeDate: string,
) {
  const { rows } = await db.query<TicketRow>(
    `UPDATE pickup_number SET status = 'expired'
     WHERE line_user_id = $1 AND id = $2
       AND status = 'waiting_for_activation' AND issue_date < $3
     RETURNING ${TICKET_COLUMNS}`,
    [lineUserId, pickupId, cafeDate],
  );
  return rows[0] ? mapTicket(rows[0]) : null;
}
