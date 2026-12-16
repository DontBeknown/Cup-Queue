import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { setTimeout } from "node:timers/promises";
import { getDatabasePool } from "../src/server/db/connection.ts";
import {
  isStaffAuthorized,
  verifyStaff,
} from "../src/server/auth/staff-session.ts";

const TEST_DATABASE_URL = process.env.CQ02_TEST_DATABASE_URL;
const APP_ORIGIN = "https://staff.example.test";
const CREDENTIALS = {
  username: "test-staff",
  password: "cq02-fixture-password",
};
const WRONG_CREDENTIALS = { ...CREDENTIALS, password: "wrong" };
const FIRST_PORT = 3310;
const SECOND_PORT = 3311;

async function startApp(t, port) {
  const instance = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      `${port}`,
    ],
    {
      env: {
        ...process.env,
        DATABASE_URL: TEST_DATABASE_URL,
        APP_ORIGIN,
        STAFF_USERNAME: CREDENTIALS.username,
        STAFF_PASSWORD: CREDENTIALS.password,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  t.after(async () => {
    if (instance.exitCode === null && instance.signalCode === null) {
      const exited = once(instance, "exit");
      instance.kill();
      await exited;
    }
  });

  let output = "";
  instance.stdout.on("data", (chunk) => (output += chunk));
  instance.stderr.on("data", (chunk) => (output += chunk));
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (output.includes("Ready in")) return;
    if (instance.exitCode !== null) break;
    await setTimeout(50);
  }
  assert.fail(`Next.js did not start on port ${port}: ${output}`);
}

function url(port, path) {
  return `http://127.0.0.1:${port}${path}`;
}

async function sessionRequest({
  port = FIRST_PORT,
  method = "POST",
  origin = APP_ORIGIN,
  cookie,
  body,
  mediaType = "application/json",
} = {}) {
  const headers = new Headers();
  if (origin) headers.set("Origin", origin);
  if (cookie) headers.set("Cookie", cookie);
  if (body !== undefined) headers.set("Content-Type", mediaType);
  const response = await fetch(url(port, "/api/staff/session"), {
    method,
    headers,
    body,
  });
  assert.equal(response.headers.get("cache-control"), "no-store");
  return response;
}

async function expectError(response, status, code) {
  assert.equal(response.status, status);
  assert.deepEqual(await response.json(), { error: { code } });
  assert.equal(response.headers.get("set-cookie"), null);
}

function expectCookie(response, maxAge) {
  assert.equal(response.status, 204);
  const [cookie, ...attributes] = response.headers
    .get("set-cookie")
    .split(/;\s*/);
  for (const attribute of [
    "httponly",
    "secure",
    "samesite=lax",
    "path=/",
    `max-age=${maxAge}`,
  ]) {
    assert.ok(attributes.some((value) => value.toLowerCase() === attribute));
  }
  assert.ok(attributes.every((value) => !/^domain=/i.test(value)));
  assert.match(
    cookie,
    maxAge ? /^cupqueue_staff_session=[\w-]{43}$/ : /^cupqueue_staff_session=$/,
  );
  return cookie;
}

async function expectStaffPage(cookie, isSignedIn) {
  const response = await fetch(url(FIRST_PORT, "/staff"), {
    headers: cookie ? { Cookie: cookie } : {},
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /\bno-store\b/);
  const html = await response.text();
  assert.equal(html.includes("เข้าสู่ระบบพนักงาน"), !isSignedIn);
  assert.equal(html.includes("จัดการคิว"), isSignedIn);
}

test("staff session contract against PostgreSQL and two app instances", async (t) => {
  assert.ok(
    TEST_DATABASE_URL,
    "Set CQ02_TEST_DATABASE_URL to a migrated, isolated test database",
  );
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  const db = getDatabasePool();
  t.after(() => db.end());
  await Promise.all([startApp(t, FIRST_PORT), startApp(t, SECOND_PORT)]);

  // Give this isolated test database a fresh login window on each run.
  await db.query("UPDATE staff_sign_in_limit SET window_ends_at = '-infinity'");
  await expectStaffPage(undefined, false);
  assert.equal(await verifyStaff(undefined), null);
  assert.equal(await isStaffAuthorized({}), false);

  const credentials = JSON.stringify(CREDENTIALS);
  const wrongCredentials = JSON.stringify(WRONG_CREDENTIALS);
  for (const origin of [null, "https://other.example.test"]) {
    await expectError(
      await sessionRequest({ origin, body: credentials }),
      403,
      "origin_not_allowed",
    );
  }
  await expectError(
    await sessionRequest({ body: credentials, mediaType: "text/plain" }),
    415,
    "unsupported_media_type",
  );
  for (const body of [
    "{",
    "{}",
    '{"username":1,"password":"x"}',
    '{"username":"x","password":""}',
    JSON.stringify({ ...CREDENTIALS, username: "x".repeat(129) }),
    JSON.stringify({ ...CREDENTIALS, password: "x".repeat(257) }),
  ]) {
    await expectError(await sessionRequest({ body }), 400, "invalid_request");
  }
  await expectError(
    await sessionRequest({ body: wrongCredentials }),
    401,
    "invalid_credentials",
  );

  const initialCookie = expectCookie(
    await sessionRequest({ body: credentials }),
    28800,
  );
  const initialToken = initialCookie.split("=")[1];
  const tokenHash = createHash("sha256").update(initialToken).digest("hex");
  const { rows } = await db.query(
    `SELECT token_hash, extract(epoch FROM expires_at - statement_timestamp()) AS seconds_left
    FROM staff_session WHERE token_hash = $1 OR token_hash = $2`,
    [tokenHash, initialToken],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].token_hash, tokenHash);
  assert.ok(rows[0].seconds_left <= 28800 && rows[0].seconds_left > 28790);
  await expectStaffPage(initialCookie, true);
  const initialPrincipal = await verifyStaff(initialToken);
  assert.ok(initialPrincipal);
  assert.equal(await isStaffAuthorized(initialPrincipal), true);

  for (const origin of [null, "https://other.example.test"]) {
    await expectError(
      await sessionRequest({ method: "DELETE", origin, cookie: initialCookie }),
      403,
      "origin_not_allowed",
    );
  }
  await expectError(
    await sessionRequest({
      method: "DELETE",
      cookie: initialCookie,
      body: "{}",
    }),
    400,
    "invalid_request",
  );
  await expectStaffPage(initialCookie, true);

  const replacement = expectCookie(
    await sessionRequest({ body: credentials, cookie: initialCookie }),
    28800,
  );
  assert.notEqual(replacement, initialCookie);
  assert.equal(await verifyStaff(initialToken), null);
  assert.equal(await isStaffAuthorized(initialPrincipal), false);
  await expectStaffPage(initialCookie, false);
  await expectStaffPage(replacement, true);

  const replacementToken = replacement.split("=")[1];
  const replacementPrincipal = await verifyStaff(replacementToken);
  assert.ok(replacementPrincipal);
  expectCookie(
    await sessionRequest({ method: "DELETE", cookie: replacement }),
    0,
  );
  assert.equal(await isStaffAuthorized(replacementPrincipal), false);
  await expectStaffPage(replacement, false);
  expectCookie(await sessionRequest({ method: "DELETE" }), 0);
  expectCookie(
    await sessionRequest({ method: "DELETE", cookie: replacement }),
    0,
  );

  const expiring = expectCookie(
    await sessionRequest({ body: credentials }),
    28800,
  );
  const expiringToken = expiring.split("=")[1];
  const expiringPrincipal = await verifyStaff(expiringToken);
  assert.ok(expiringPrincipal);
  await db.query(
    "UPDATE staff_session SET expires_at = statement_timestamp() WHERE token_hash = $1",
    [createHash("sha256").update(expiringToken).digest("hex")],
  );
  assert.equal(await verifyStaff(expiringToken), null);
  assert.equal(await isStaffAuthorized(expiringPrincipal), false);
  await expectStaffPage(expiring, false);
  expectCookie(await sessionRequest({ method: "DELETE", cookie: expiring }), 0);

  const responses = await Promise.all(
    [
      FIRST_PORT,
      SECOND_PORT,
      FIRST_PORT,
      SECOND_PORT,
      FIRST_PORT,
      SECOND_PORT,
      FIRST_PORT,
    ].map((port) => sessionRequest({ port, body: wrongCredentials })),
  );
  assert.deepEqual(
    responses.map(({ status }) => status).sort(),
    [401, 401, 401, 401, 401, 429, 429],
  );
  for (const port of [FIRST_PORT, SECOND_PORT]) {
    await expectError(
      await sessionRequest({ port, body: credentials }),
      429,
      "rate_limited",
    );
  }
  await db.query(
    "UPDATE staff_sign_in_limit SET window_ends_at = statement_timestamp()",
  );
  const recovered = expectCookie(
    await sessionRequest({ port: SECOND_PORT, body: credentials }),
    28800,
  );
  expectCookie(
    await sessionRequest({ method: "DELETE", cookie: recovered }),
    0,
  );
});
