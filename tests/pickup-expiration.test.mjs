import assert from "node:assert/strict";
import test from "node:test";
import { verifyCustomer } from "../src/server/auth/customer-principal.ts";
import { getDatabasePool } from "../src/server/db/connection.ts";
import { createPickupQueue } from "../src/server/queue/pickup-queue.ts";

test("CQ-02A expires waiting tickets at Bangkok midnight and keeps activated tickets open", async (t) => {
  const databaseUrl = process.env.CQ02A_TEST_DATABASE_URL;
  assert.ok(
    databaseUrl,
    "Set CQ02A_TEST_DATABASE_URL to a fresh, migrated test database",
  );
  process.env.DATABASE_URL = databaseUrl;
  process.env.NODE_ENV = "development";
  process.env.CQ03_LOCAL_CUSTOMER = "1";
  const db = getDatabasePool();
  t.after(() => db.end());
  const existing = await db.query("SELECT 1 FROM pickup_number LIMIT 1");
  assert.equal(existing.rowCount, 0, "Use a fresh test database for this run");

  const { customer: first } = await verifyCustomer("cq03-local-a");
  const { customer: second } = await verifyCustomer("cq03-local-b");
  const { customer: third } = await verifyCustomer("cq03-local-c");
  assert.ok(first && second && third);
  let now = new Date("2030-05-12T16:59:59.999Z");
  const midnightQueue = createPickupQueue({ now: () => now });
  const { ticket: waiting } = await midnightQueue.claimOrReopen(first);
  const { ticket: activated } = await midnightQueue.claimOrReopen(second);
  const { ticket: racing } = await midnightQueue.claimOrReopen(third);
  await db.query(
    "UPDATE pickup_number SET status = 'new', activated_at = $2 WHERE id = $1",
    [activated.pickupId, now],
  );
  assert.equal(waiting.issueDate, "2030-05-12");
  assert.deepEqual(
    await midnightQueue.getOwnedTicket(first, waiting.pickupId),
    waiting,
  );

  now = new Date("2030-05-12T17:00:00.000Z");
  const expired = { ...waiting, status: "expired" };
  assert.deepEqual(
    await midnightQueue.getOwnedTicket(first, waiting.pickupId),
    expired,
  );
  assert.deepEqual(
    await midnightQueue.getOwnedTicket(first, waiting.pickupId),
    expired,
  );
  const saved = await db.query(
    "SELECT status FROM pickup_number WHERE id = $1",
    [waiting.pickupId],
  );
  assert.equal(saved.rows[0].status, "expired");
  const counter = await db.query(
    "SELECT 1 FROM daily_pickup_counter WHERE issue_date = '2030-05-13'",
  );
  assert.equal(counter.rowCount, 0);

  const replacement = await midnightQueue.claimOrReopen(first);
  assert.equal(replacement.isCreated, true);
  assert.equal(replacement.ticket.pickupNumber, 1);
  assert.equal(replacement.ticket.issueDate, "2030-05-13");
  assert.notEqual(replacement.ticket.pickupId, waiting.pickupId);
  assert.deepEqual(await midnightQueue.claimOrReopen(second), {
    isCreated: false,
    ticket: { ...activated, status: "new" },
  });

  const [read, claim] = await Promise.all([
    midnightQueue.getOwnedTicket(third, racing.pickupId),
    midnightQueue.claimOrReopen(third),
  ]);
  assert.deepEqual(read, { ...racing, status: "expired" });
  assert.equal(claim.isCreated, true);
  assert.equal(claim.ticket.issueDate, "2030-05-13");
  assert.equal(claim.ticket.pickupNumber, 2);
  assert.deepEqual(await midnightQueue.claimOrReopen(third), {
    ticket: claim.ticket,
    isCreated: false,
  });
  assert.deepEqual(
    await midnightQueue.getOwnedTicket(third, racing.pickupId),
    read,
  );

  now = new Date("2030-05-13T17:00:00.000Z");
  const claimFirst = await midnightQueue.claimOrReopen(first);
  assert.equal(claimFirst.isCreated, true);
  assert.equal(claimFirst.ticket.issueDate, "2030-05-14");
  assert.equal(claimFirst.ticket.pickupNumber, 1);
  assert.deepEqual(
    await midnightQueue.getOwnedTicket(first, replacement.ticket.pickupId),
    { ...replacement.ticket, status: "expired" },
  );
});
