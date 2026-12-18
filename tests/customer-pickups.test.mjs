import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { setTimeout } from "node:timers/promises";
import { getDatabasePool } from "../src/server/db/connection.ts";

const DATABASE_URL = process.env.CQ03_TEST_DATABASE_URL;
const BASE_URL = "http://127.0.0.1:3312";
const PICKUPS = "/api/customer/pickups";

async function startApp(t, env) {
  const app = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "dev",
      "--webpack",
      "--hostname",
      "127.0.0.1",
      "--port",
      "3312",
    ],
    { env, stdio: ["ignore", "pipe", "pipe"] },
  );
  t.after(async () => {
    if (app.exitCode !== null || app.signalCode !== null) return;
    const exited = once(app, "exit");
    app.kill();
    await exited;
  });
  let output = "";
  app.stdout.on("data", (chunk) => (output += chunk));
  app.stderr.on("data", (chunk) => (output += chunk));
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (output.includes("Ready in")) return;
    if (app.exitCode !== null) break;
    await setTimeout(50);
  }
  assert.fail(`Next.js did not start: ${output}`);
}

async function request(path, { method = "GET", token, body } = {}) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body,
  });
  return response;
}

async function expectResponse(response, status) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("cache-control"), "no-store");
  return response.json();
}

test("CQ-03 customer routes and PostgreSQL allocation", async (t) => {
  assert.ok(
    DATABASE_URL,
    "Set CQ03_TEST_DATABASE_URL to a fresh, migrated test database",
  );
  const env = { ...process.env, DATABASE_URL, CQ03_LOCAL_CUSTOMER: "1" };
  await startApp(t, env);

  const claim = (token, body) =>
    request(PICKUPS, { method: "POST", token, body });
  assert.deepEqual(await expectResponse(await claim(), 401), {
    error: { code: "unauthenticated" },
  });
  assert.deepEqual(await expectResponse(await claim("invalid"), 401), {
    error: { code: "unauthenticated" },
  });
  const a = "cq03-local-a";
  const b = "cq03-local-b";
  assert.deepEqual(await expectResponse(await claim(a, "{}"), 400), {
    error: { code: "invalid_request" },
  });
  assert.deepEqual(
    await expectResponse(await request(`${PICKUPS}/bad-id`, { token: a }), 400),
    { error: { code: "invalid_request" } },
  );

  process.env.DATABASE_URL = DATABASE_URL;
  const db = getDatabasePool();
  t.after(() => db.end());
  const countPickups = async () =>
    (await db.query("SELECT count(*)::int AS count FROM pickup_number")).rows[0]
      .count;
  assert.equal(
    await countPickups(),
    0,
    "Use a fresh test database for this run",
  );

  const claims = await Promise.all(Array.from({ length: 5 }, () => claim(a)));
  assert.deepEqual(
    claims.map(({ status }) => status).sort(),
    [200, 200, 200, 200, 201],
  );
  const created = claims.find(({ status }) => status === 201);
  const { ticket } = await expectResponse(created, 201);
  const path = `${PICKUPS}/${ticket.pickupId}`;
  assert.equal(created.headers.get("location"), path);
  assert.deepEqual(Object.keys(ticket).sort(), [
    "issueDate",
    "pickupId",
    "pickupNumber",
    "status",
  ]);
  assert.match(ticket.issueDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(ticket.pickupNumber, 1);
  assert.equal(ticket.status, "waiting_for_activation");
  for (const reopened of claims.filter(({ status }) => status === 200)) {
    assert.deepEqual(await expectResponse(reopened, 200), { ticket });
  }

  assert.deepEqual(
    await expectResponse(await request(path, { token: b }), 404),
    { error: { code: "pickup_not_found" } },
  );
  assert.deepEqual(await expectResponse(await request(path), 401), {
    error: { code: "unauthenticated" },
  });
  assert.deepEqual(
    await expectResponse(await request(path, { token: a }), 200),
    { ticket },
  );
  assert.equal(await countPickups(), 1);

  const { verifyCustomer } =
    await import("../src/server/auth/customer-principal.ts");
  const { createPickupQueue } =
    await import("../src/server/queue/pickup-queue.ts");
  process.env.NODE_ENV = "development";
  process.env.CQ03_LOCAL_CUSTOMER = "1";
  const { customer: first } = await verifyCustomer(a);
  const { customer: second } = await verifyCustomer(b);
  const { customer: third } = await verifyCustomer("cq03-local-c");
  assert.ok(first && second && third);
  process.env.NODE_ENV = "production";
  process.env.LINE_LOGIN_CHANNEL_ID = "test-channel";
  assert.deepEqual(
    await verifyCustomer(a, async () => ({ status: "invalid" })),
    { status: "invalid" },
  );
  const queue = createPickupQueue({
    now: () => new Date("2030-02-01T17:00:00Z"),
  });
  const sameDayQueue = createPickupQueue({
    now: () => new Date(`${ticket.issueDate}T12:00:00+07:00`),
  });
  assert.deepEqual(
    await sameDayQueue.getOwnedTicket(first, ticket.pickupId),
    ticket,
  );
  assert.deepEqual(await sameDayQueue.claimOrReopen(first), {
    ticket,
    isCreated: false,
  });
  await assert.rejects(() => queue.claimOrReopen({}), /verified customer/i);
  await assert.rejects(
    () => queue.getOwnedTicket({}, ticket.pickupId),
    /verified customer/i,
  );

  await db.query(`ALTER TABLE pickup_number ADD CONSTRAINT test_reject_new_date
    CHECK (issue_date <> '2030-02-02') NOT VALID`);
  try {
    await assert.rejects(() => queue.claimOrReopen(second), { code: "23514" });
    const counter = await db.query(
      "SELECT 1 FROM daily_pickup_counter WHERE issue_date = '2030-02-02'",
    );
    assert.equal(counter.rowCount, 0);
  } finally {
    await db.query(
      "ALTER TABLE pickup_number DROP CONSTRAINT test_reject_new_date",
    );
  }
  const otherClaims = await Promise.all([
    queue.claimOrReopen(second),
    queue.claimOrReopen(third),
  ]);
  assert.deepEqual(
    otherClaims.map(({ ticket }) => ticket.pickupNumber).sort(),
    [1, 2],
  );
  for (const result of otherClaims) {
    assert.equal(result.ticket.issueDate, "2030-02-02");
    assert.equal(result.isCreated, true);
  }
  assert.equal(await countPickups(), 3);

  const insert = (date, number, user) =>
    db.query(
      `INSERT INTO pickup_number (id, issue_date, number, line_user_id, status, issued_at)
     VALUES ($1, $2, $3, $4, 'waiting_for_activation', now())`,
      [randomUUID(), date, number, user],
    );
  await assert.rejects(
    () => db.query("INSERT INTO daily_pickup_counter VALUES ('2030-02-01', 0)"),
    { code: "23514" },
  );
  await assert.rejects(() => insert("2030-02-02", 0, "fixture-d"), {
    code: "23514",
  });
  await assert.rejects(() => insert("2030-02-02", 1, "fixture-d"), {
    code: "23505",
  });
  await assert.rejects(() => insert("2030-02-02", 3, "cq03-fixture-a"), {
    code: "23505",
  });
});
