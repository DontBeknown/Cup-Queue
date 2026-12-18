import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  evaluateAction,
  getNextAction,
} from "../src/domain/pickup/staff-pickup.ts";
import { createPickupQueue } from "../src/server/queue/pickup-queue.ts";

test("waiting pickups can only be activated on their Bangkok issue date", () => {
  const row = { status: "waiting_for_activation", issueDate: "2030-05-13" };
  assert.equal(getNextAction(row, "2030-05-12"), null);
  assert.equal(
    evaluateAction(row, "activate", "2030-05-12").outcome,
    "transition_conflict",
  );
  assert.equal(getNextAction(row, "2030-05-13"), "activate");
  assert.equal(
    evaluateAction(row, "activate", "2030-05-13").outcome,
    "applied",
  );
});

test("staff queue methods reject unissued principals before accessing the database", async () => {
  const queue = createPickupQueue();
  for (const call of [
    () => queue.listOpenPickups({}),
    () => queue.findPickups({}, 24),
    () => queue.getPickup({}, "pickup"),
    () => queue.applyPickupAction({}, "pickup", "activate"),
    () => queue.retryReadyNotification({}, "pickup"),
  ]) {
    await assert.rejects(async () => call(), {
      name: "StaffAuthorizationError",
    });
  }
});

test("staff dated actions and LINE retry run through PostgreSQL", async (t) => {
  assert.ok(
    process.env.CQ_QUEUE_TEST_DATABASE_URL,
    "Use a fresh, migrated PostgreSQL database",
  );
  process.env.DATABASE_URL = process.env.CQ_QUEUE_TEST_DATABASE_URL;
  process.env.STAFF_USERNAME = "queue-staff";
  process.env.STAFF_PASSWORD = "workflow-fixture";
  process.env.NODE_ENV = "development";
  process.env.CQ03_LOCAL_CUSTOMER = "1";

  const { getDatabasePool } = await import("../src/server/db/connection.ts");
  const { verifyCustomer } =
    await import("../src/server/auth/customer-principal.ts");
  const { createStaffSession, endStaffSession, verifyStaff } =
    await import("../src/server/auth/staff-session.ts");
  const db = getDatabasePool();
  t.after(() => db.end());
  assert.equal(
    (await db.query("SELECT count(*) FROM pickup_number")).rows[0].count,
    "0",
  );

  const { token } = await createStaffSession(
    { username: "queue-staff", password: "workflow-fixture" },
    undefined,
  );
  const staff = await verifyStaff(token);
  assert.ok(staff);
  const accounts = await Promise.all(
    ["a", "b", "c"].map(
      async (name) => (await verifyCustomer(`cq03-local-${name}`)).customer,
    ),
  );
  assert.ok(accounts.every(Boolean));

  let clock = new Date("2030-05-12T16:59:59.999Z");
  const attempts = [];
  let adapter = async () => "temporary";
  const queue = createPickupQueue({
    now: () => clock,
    push: (payload, signal) => {
      attempts.push(payload);
      return adapter(payload, signal);
    },
  });
  const [todayCustomer, yesterdayCustomer, staleCustomer] = accounts;
  const { ticket: yesterday } = await queue.claimOrReopen(yesterdayCustomer);
  const { ticket: stale } = await queue.claimOrReopen(staleCustomer);
  assert.deepEqual(
    (await queue.listOpenPickups(staff)).map(({ pickupId, nextAction }) => [
      pickupId,
      nextAction,
    ]),
    [
      [yesterday.pickupId, "activate"],
      [stale.pickupId, "activate"],
    ],
  );

  clock = new Date("2030-05-12T17:00:00.000Z");
  const { ticket: today } = await queue.claimOrReopen(todayCustomer);
  assert.equal(today.pickupNumber, yesterday.pickupNumber);
  assert.deepEqual(
    (await queue.listOpenPickups(staff)).map(({ pickupId }) => pickupId),
    [today.pickupId],
  );
  const matches = await queue.findPickups(staff, today.pickupNumber);
  assert.deepEqual(
    matches.map(({ status }) => status),
    ["waiting_for_activation", "expired"],
  );
  const lateActivation = await queue.applyPickupAction(
    staff,
    stale.pickupId,
    "activate",
  );
  assert.equal(lateActivation.outcome, "transition_conflict");
  assert.equal(lateActivation.pickup.status, "expired");

  const act = (action) =>
    queue.applyPickupAction(staff, today.pickupId, action);
  const activation = await Promise.all([act("activate"), act("activate")]);
  assert.deepEqual(activation.map(({ outcome }) => outcome).sort(), [
    "already_applied",
    "applied",
  ]);
  assert.equal(activation[0].pickup.activatedAt, clock.toISOString());
  assert.equal((await act("confirm_pickup")).outcome, "transition_conflict");
  assert.equal((await act("start_preparing")).pickup.nextAction, "mark_ready");

  const firstStarted = Promise.withResolvers();
  const firstSend = Promise.withResolvers();
  let wasAborted = false;
  adapter = (_payload, signal) => {
    signal.addEventListener(
      "abort",
      () => {
        wasAborted = true;
        firstSend.resolve("unknown");
      },
      { once: true },
    );
    firstStarted.resolve();
    return firstSend.promise;
  };
  const ready = act("mark_ready");
  await Promise.race([
    firstStarted.promise,
    ready.then(() => assert.fail("Push was not attempted")),
  ]);
  assert.equal(
    (await queue.getOwnedTicket(todayCustomer, today.pickupId)).status,
    "ready",
  );
  assert.equal(
    (await queue.getPickup(staff, today.pickupId)).notification.state,
    "sending",
  );
  assert.equal((await act("mark_ready")).outcome, "already_applied");
  assert.equal(
    (await queue.retryReadyNotification(staff, today.pickupId)).conflict,
    "notification_in_flight",
  );
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].recipient, "cq03-fixture-a");
  assert.equal(attempts[0].message, "ออเดอร์ #001 พร้อมรับที่เคาน์เตอร์แล้ว");
  assert.match(attempts[0].retryKey, /^[\da-f-]{36}$/);
  assert.deepEqual((await ready).pickup.notification, {
    state: "unknown",
    canRetry: true,
  });
  assert.equal(wasAborted, true);

  const retryStarted = Promise.withResolvers();
  const retrySend = Promise.withResolvers();
  adapter = () => {
    retryStarted.resolve();
    return retrySend.promise;
  };
  const retry = queue.retryReadyNotification(staff, today.pickupId);
  await Promise.race([
    retryStarted.promise,
    retry.then(() => assert.fail("Retry did not send")),
  ]);
  assert.equal(
    (await queue.retryReadyNotification(staff, today.pickupId)).conflict,
    "notification_in_flight",
  );
  assert.deepEqual(attempts, [attempts[0], attempts[0]]);
  assert.equal((await act("confirm_pickup")).pickup.status, "picked_up");
  retrySend.resolve("prior_acceptance");
  assert.deepEqual((await retry).pickup.notification, {
    state: "accepted",
    canRetry: false,
  });
  assert.equal((await act("confirm_pickup")).outcome, "already_applied");
  assert.equal(
    (await queue.retryReadyNotification(staff, today.pickupId)).conflict,
    "pickup_not_ready",
  );
  assert.deepEqual(await queue.listOpenPickups(staff), []);
  assert.equal(
    (await queue.getPickup(staff, today.pickupId)).status,
    "picked_up",
  );

  const { ticket: second } = await queue.claimOrReopen(yesterdayCustomer);
  const secondAction = (action) =>
    queue.applyPickupAction(staff, second.pickupId, action);
  await secondAction("activate");
  await secondAction("start_preparing");
  adapter = async () => "temporary";
  assert.deepEqual((await secondAction("mark_ready")).pickup.notification, {
    state: "retryable",
    canRetry: true,
  });
  clock = new Date(clock.getTime() + 24 * 60 * 60 * 1000);
  assert.equal(
    (await queue.retryReadyNotification(staff, second.pickupId)).conflict,
    "retry_window_closed",
  );
  assert.equal(
    (await queue.claimOrReopen(yesterdayCustomer)).ticket.pickupId,
    second.pickupId,
  );
  assert.equal(attempts.length, 3);

  const { ticket: third } = await queue.claimOrReopen(staleCustomer);
  const thirdAction = (action) =>
    queue.applyPickupAction(staff, third.pickupId, action);
  await thirdAction("activate");
  await thirdAction("start_preparing");
  adapter = async () => "permanent";
  assert.equal(
    (await thirdAction("mark_ready")).pickup.notification.state,
    "failed",
  );
  assert.equal(
    (await queue.retryReadyNotification(staff, third.pickupId)).conflict,
    "notification_failed",
  );
  assert.deepEqual(
    (await queue.listOpenPickups(staff)).map((row) => row.pickupId),
    [second.pickupId, third.pickupId],
  );
  const { ticket: fourth } = await queue.claimOrReopen(todayCustomer);
  const fourthAction = (action) =>
    queue.applyPickupAction(staff, fourth.pickupId, action);
  await fourthAction("activate");
  await fourthAction("start_preparing");
  await db.query(`ALTER TABLE ready_notification ADD CONSTRAINT fixture_reject_notification
    CHECK (message = '') NOT VALID`);
  try {
    await assert.rejects(fourthAction("mark_ready"), { code: "23514" });
    assert.equal(
      (await queue.getPickup(staff, fourth.pickupId)).status,
      "preparing",
    );
    assert.equal(attempts.length, 4);
  } finally {
    await db.query(
      "ALTER TABLE ready_notification DROP CONSTRAINT fixture_reject_notification",
    );
  }

  // An interrupted request can leave Ready committed before the first lease.
  await db.query("UPDATE pickup_number SET status = 'ready' WHERE id = $1", [
    fourth.pickupId,
  ]);
  await db.query(
    `INSERT INTO ready_notification (pickup_id, recipient_line_user_id, message, retry_key, status, created_at)
     VALUES ($1, 'saved-recipient', 'saved-message', gen_random_uuid(), 'pending', $2)`,
    [fourth.pickupId, clock],
  );
  assert.deepEqual(
    (await queue.getPickup(staff, fourth.pickupId)).notification,
    { state: "pending", canRetry: true },
  );
  const stalledStarted = Promise.withResolvers();
  const stalledSend = Promise.withResolvers();
  adapter = () => {
    stalledStarted.resolve();
    return stalledSend.promise;
  };
  const oldAttempt = queue.retryReadyNotification(staff, fourth.pickupId);
  await Promise.race([
    stalledStarted.promise,
    oldAttempt.then(() => assert.fail("No send for pending notification")),
  ]);
  clock = new Date(clock.getTime() + 31_000);
  assert.deepEqual(
    (await queue.getPickup(staff, fourth.pickupId)).notification,
    { state: "unknown", canRetry: true },
  );
  adapter = async () => "accepted";
  assert.equal(
    (await queue.retryReadyNotification(staff, fourth.pickupId)).pickup
      .notification.state,
    "accepted",
  );
  stalledSend.resolve("permanent");
  assert.equal((await oldAttempt).pickup.notification.state, "accepted");
  assert.deepEqual(attempts.slice(-2), [attempts.at(-1), attempts.at(-1)]);
  assert.equal(attempts.at(-1).recipient, "saved-recipient");

  const oldActive = randomUUID();
  const oldClosed = randomUUID();
  await db.query(`INSERT INTO daily_pickup_counter (issue_date, last_number)
    VALUES ('2030-05-08', 1), ('2030-05-09', 1)`);
  await db.query(
    `INSERT INTO pickup_number (id, issue_date, number, line_user_id, status, issued_at, activated_at)
    VALUES ($1, '2030-05-08', 1, 'older-active', 'new', $3, $4),
           ($2, '2030-05-09', 1, 'older-closed', 'picked_up', $3, $4)`,
    [
      oldActive,
      oldClosed,
      new Date("2030-05-08T06:00:00Z"),
      new Date("2030-05-13T17:00:00Z"),
    ],
  );
  const dated = await queue.findPickups(staff, 1);
  assert.equal(dated.at(-1).pickupId, oldActive);
  assert.ok(dated.every((row) => row.pickupId !== oldClosed));
  clock = new Date("2030-05-14T17:00:00Z");
  const waitingToday = randomUUID();
  await db.query(`INSERT INTO daily_pickup_counter (issue_date, last_number)
    VALUES ('2030-05-15', 1)`);
  await db.query(
    `INSERT INTO pickup_number (id, issue_date, number, line_user_id, status, issued_at)
     VALUES ($1, '2030-05-15', 1, 'today-waiting', 'waiting_for_activation', $2)`,
    [waitingToday, clock],
  );
  const open = await queue.listOpenPickups(staff);
  assert.deepEqual(
    open.map((row) => row.pickupId),
    [
      waitingToday,
      second.pickupId,
      ...[third.pickupId, fourth.pickupId, oldActive].sort(),
    ],
  );
  assert.equal(open[0].nextAction, "activate");
  assert.equal(
    open.find((row) => row.pickupId === oldActive).pickupNumber,
    open[0].pickupNumber,
  );

  await endStaffSession(token);
  await assert.rejects(queue.getPickup(staff, today.pickupId), {
    name: "StaffAuthorizationError",
  });
});

test("the LINE push adapter sends the saved payload and maps provider outcomes", async () => {
  const { pushToLine } = await import("../src/server/line/ready-push.ts");
  const payload = {
    recipient: "test-customer",
    message: "ออเดอร์ #024 พร้อมรับที่เคาน์เตอร์แล้ว",
    retryKey: "retry-fixture",
  };
  for (const [status, headers, outcome] of [
    [200, {}, "accepted"],
    [409, { "x-line-accepted-request-id": "fixture" }, "prior_acceptance"],
    [409, {}, "unknown"],
    [429, {}, "temporary"],
    [503, {}, "temporary"],
    [400, {}, "permanent"],
  ]) {
    const result = await pushToLine(
      payload,
      "fixture-token",
      new AbortController().signal,
      async (url, options) => {
        assert.equal(url, "https://api.line.me/v2/bot/message/push");
        assert.equal(options.headers["X-Line-Retry-Key"], payload.retryKey);
        assert.deepEqual(JSON.parse(options.body), {
          to: payload.recipient,
          messages: [{ type: "text", text: payload.message }],
        });
        return new Response(null, { status, headers });
      },
    );
    assert.equal(result, outcome);
  }
});
