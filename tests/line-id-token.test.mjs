import assert from "node:assert/strict";
import test from "node:test";
import { verifyLineIdToken } from "../src/server/auth/line-id-token.ts";

const CHANNEL_ID = "1234567890";
const LINE_USER_ID = "U0123456789abcdef0123456789abcdef";
const claims = {
  iss: "https://access.line.me",
  aud: CHANNEL_ID,
  sub: LINE_USER_ID,
  exp: Math.floor(Date.now() / 1000) + 60,
};

test("verifies the raw token with LINE before returning the verified subject", async () => {
  const result = await verifyLineIdToken(
    "raw.token.value",
    CHANNEL_ID,
    async (url, options) => {
      assert.equal(url, "https://api.line.me/oauth2/v2.1/verify");
      assert.equal(options.method, "POST");
      assert.equal(options.body.get("id_token"), "raw.token.value");
      assert.equal(options.body.get("client_id"), CHANNEL_ID);
      return Response.json(claims);
    },
  );
  assert.deepEqual(result, { status: "verified", lineUserId: LINE_USER_ID });
});

test("rejects expired and misdirected claims and fails closed on a malformed response", async () => {
  for (const [patch, status] of [
    [{ exp: 1 }, "invalid"],
    [{ aud: "another-channel" }, "invalid"],
    [{ iss: "https://example.com" }, "invalid"],
    [{ sub: undefined }, "unavailable"],
  ]) {
    const result = await verifyLineIdToken("token", CHANNEL_ID, async () =>
      Response.json({ ...claims, ...patch }),
    );
    assert.deepEqual(result, { status });
  }
});

test("distinguishes rejected tokens from upstream failures", async () => {
  for (const [code, status] of [
    [400, "invalid"],
    [429, "unavailable"],
    [500, "unavailable"],
  ]) {
    const result = await verifyLineIdToken(
      "token",
      CHANNEL_ID,
      async () => new Response(null, { status: code }),
    );
    assert.deepEqual(result, { status });
  }
});
