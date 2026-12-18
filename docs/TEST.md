# CupQueue MVP test handoff

Use this handoff to verify each implementation ticket and sign off the café demo. Run the repository checks against isolated PostgreSQL databases before the live café walkthrough.

Use the [implementation plan](IMPLEMENTATION.md#ticket-order-and-verification) for dependencies, the [requirements](REQUIREMENT.md#how-to-tell-the-demo-works) for demo acceptance, the [architecture](ARCHITECHTURE.md) for queue and database constraints, the [HTTP route contract](ARCHITECHTURE.md#http-routes) for request and response details, and the [UI design](UI_DESIGN.md) for Thai copy and interaction.

## Test setup and automation

- Apply versioned migrations to an isolated test PostgreSQL database. Give concurrent requests separate connections. Run behavior through the public queue interface with server-issued customer or staff principals. Inspect persisted rows with read-only queries when checking constraints, atomic writes, and attempt counts.
- Use a controlled clock for Asia/Bangkok midnight, session expiry, send leases, and the retry deadline. Use synchronization points or a held LINE response to reproduce races.
- Prepare synthetic LINE identities A and B and a test staff login. Seed dated tickets with the same pickup number and fixtures in the statuses needed for each case. Display the issue date and number together. Read and mutate by pickupId.
- Use the identity and LINE push test adapters locally. Exercise acceptance, confirmed prior acceptance, temporary failure, unknown outcome, permanent failure, and a held response. Use deployed HTTPS, demo Neon, the test Official Account, and real test phones for live smoke.
- Record the build or commit, environment, migration version, fixture IDs, test clock, device or browser, exact command, and result. Keep passwords, bearer tokens, raw session cookies, LINE user IDs, and retry keys out of shared evidence.

| Layer | What to automate |
| --- | --- |
| Pure pickup rules | Allowed and invalid transitions, repeated actions, and expiration at Bangkok midnight. |
| PostgreSQL and queue integration | Migration and persistence checks, staff session lifecycle, concurrent pickup allocation, stale writes, notification atomicity, leases, and retry deadlines. |
| HTTP | Authenticated and unauthenticated calls to the running app, origin enforcement, input validation, response shape, caching, and recovery. Also exercise protected server calls directly. |
| Browser integration | Claim and reopen, staff activation and handover, Thai error recovery, and session expiry with deterministic test adapters. |
| Manual smoke | Real LIFF launch and identity verification, actual LINE chat receipt, and QR-to-handover on a test phone and staff device. |

For a behavior change or fix, write a focused regression test and watch it fail for the expected reason. Make the smallest fix, see the test pass, then refactor with the full available suite green. On each ticket run the available formatter check, linter, production build, and relevant tests. Record failure names even if they were already failing.

## Ticket checks

### CQ-01 · Run CupQueue locally

**Blocked by** None.

1. Follow the documented install and start instructions from a clean checkout. Expect the Next.js app to start and the formatting, lint, and production build checks to pass.
2. Follow the configuration and migration instructions against an empty test database. Verify the steps are reproducible and credentials come from server-side configuration.

Capture the commands, check outputs, and migration result.

### CQ-01A · Open the demo app over HTTPS

**Blocked by** CQ-01.

1. Open the stable Vercel HTTPS URL from a phone. Run the server-side connection check. Expect the page to load and the deployment to reach the configured Neon database.
2. Verify the documented deployment, server-side configuration, and migration steps are sufficient to redeploy the demo.

Capture the deployed build, URL, and server-side database result.

### CQ-01B · Verify LINE identity and message receipt

**Blocked by** CQ-01A. **Requires** LINE channel access and a test account that has added the Official Account.

1. Confirm the LINE Login and Messaging API channels share a provider and LIFF requests the `openid` scope. Open the demo from LINE. Verify that the server validates the ID token verification response for the configured channel before using its subject.
2. Send a Thai test push to that verified account. Record both provider acceptance and receipt in the test phone's chat in the demo runbook.

### CQ-02 · Sign in to CupQueue as staff

**Blocked by** CQ-01.

| Case | Steps and expected result |
| --- | --- |
| CQ-02.1 | Open the protected staff area signed out. Expect the Thai sign-in and no queue data. Sign in by keyboard, including Enter, and by touch. Rejected credentials keep the username and show the Thai error. |
| CQ-02.2 | Sign in with a presented session. Expect a fresh cookie, only its token hash saved in PostgreSQL, and expiry in eight hours. Check that the replaced and expired sessions cannot read protected data over HTTP or direct server calls. Recheck authorization on each protected request. |
| CQ-02.3 | Check the HTTPS cookie attributes in the HTTP checklist. Sign out and verify the row is invalidated and the cookie cleared. Repeat with absent and expired sessions. Missing or wrong origin on either session route returns `403` and leaves session state intact. |
| CQ-02.4 | Submit failed sign-ins across two app instances through the configured limit. Expect one shared limit and `429`. Verify credential and protected responses are uncached. |

Capture status codes, redacted cookie attributes, saved expiry, and both instances' throttling results.

### CQ-03 · Claim, reopen, and refresh a pickup number

**Blocked by** CQ-01.

| Case | Steps and expected result |
| --- | --- |
| CQ-03.1 | Claim on an empty Bangkok date. Expect `201` with `Location` and dated **#001** in **รอพนักงานยืนยัน**. Reopen for `200` and the same ticket. Read by UUID without allocating. Simulate refresh failure and verify the last confirmed ticket stays visible with Thai recovery. |
| CQ-03.2 | Run concurrent claims for A, then for multiple distinct accounts. Expect one ID and one open row per account, and distinct numbers on the same date. Reconnect and reopen to verify committed persistence. |
| CQ-03.3 | Read A's UUID as B and as A. Expect `404` for B and the ticket for A. Exercise invalid credentials, malformed UUID, no-store, and the customer ticket response fields. |
| CQ-03.4 | Apply pickup migrations to a fresh database. Check the documented constraints for positive counters and numbers, unique date and number, and one open pickup per LINE user. Expect the same display number to be permitted on different issue dates. Verify that allocation and ticket creation persist together. |

Capture the response headers, concurrent results, and persisted row counts.

### CQ-02A · Replace an expired waiting ticket after Bangkok midnight

**Blocked by** CQ-03.

1. Seed a waiting pickup and a different account's activated pickup. Advance the clock from just before midnight to the next Bangkok date without traffic. Read the waiting UUID. Expect the original row to be persisted and returned as expired and the screen to show **คิวหมดอายุแล้ว**.
2. Refresh the expired ticket, then tap **รับคิวใหม่**. Refresh allocates nothing. The explicit claim gets a new UUID and **#001** on an empty new date. The activated customer reopens their original dated pickup.
3. Race a claim and a read of the stale waiting UUID using separate connections. Expect the read to return the original expired ticket and the claim to return one new open ticket. A repeat claim returns that same replacement. CQ-04 covers the staff boundary.

Capture the controlled timestamps and dated pickup rows.

### CQ-04 · Find, activate, prepare, and hand over pickups

**Blocked by** CQ-02 and CQ-02A. Seed a Ready pickup for handover. CQ-06 adds the Preparing-to-Ready transition and LINE send.

| Case | Steps and expected result |
| --- | --- |
| CQ-04.1 | Search with **24**, **024**, and **#024**. Seed today and yesterday matches, an older active match, and an older closed match. Expect identical eligible results, newest issue date first and dates visible. Search a missing number and check the Thai empty state. |
| CQ-04.2 | Cross Bangkok midnight and independently exercise lookup and attempted activation for stale waiting pickups. Expect expiration to persist in each case. Activation returns a conflict with the expired row. A pickup activated before midnight stays active. |
| CQ-04.3 | Activate today's waiting pickup after simulated counter payment. Repeat and race activation, then start preparing. Expect one New row with a stable activation timestamp. A repeated action targeting the current status returns `already_applied`. Active rows sort by activatedAt, then pickupId, ascending. |
| CQ-04.4 | Confirm handover on a seeded Ready row, then read it by UUID. Expect its removal from the active list and a readable Picked up row. Repeating handover returns `already_applied`. An out-of-order action on another row returns `409` and the current row. |
| CQ-04.5 | Complete the Thai staff flow by keyboard and touch. Simulate an uncertain write and staff session expiry. The dashboard fetches the saved row before enabling another action. Handover moves focus to the next row or queue heading, and session expiry clears queue data and returns to sign-in. CQ-04A covers focus and refresh in the open dashboard. |

Run the applicable staff HTTP checks below. Capture dated lookup API results, state transitions, response codes, and focus observations.

### CQ-04A · Work the full open queue from the staff dashboard

**Blocked by** CQ-04.

| Case | Steps and expected result |
| --- | --- |
| CQ-04A.1 | Seed today's waiting tickets out of order, past-date waiting tickets, same-number active tickets across dates, and closed tickets. Expect today's waiting list in number order and the active list in activation order, with dates visible and closed or past-date waiting rows omitted. Cross Bangkok midnight and verify that only the waiting list rolls over. |
| CQ-04A.2 | Sign in and confirm payment on a waiting row. It moves once to the active list and keyboard focus follows the moved row. Run preparation, Ready, retry when eligible, and handover from the dashboard. Confirm handover removes the row and places focus on the next active row or the heading. |
| CQ-04A.3 | Open `/staff` and compare its initial rows with authenticated `GET /api/staff/pickups` without a query. Verify `Cache-Control: no-store`, row actions, no private fields, and `401` when signed out. Verify an empty array and confirm the optional number lookup still works. |
| CQ-04A.4 | Open two staff tabs. Create a pickup and verify it appears on refresh. Interrupt refresh, then restore it. The last confirmed rows stay visible and the update control recovers. Check an initial load failure, an uncertain save, and session expiry. |
| CQ-04A.5 | Test 375 px portrait, phone landscape, and desktop. Verify the lists reflow without horizontal scrolling, Thai text can wrap, and controls are usable with touch and keyboard. At production, verify health, signed-out access, and the signed-in staff queue on the stable URL. |

**Release verification (18 December 2026, build `5a6cbdf`).** The local production build, lint, formatter, and LINE identity, staff HTTP, customer HTTP, queue, and expiration suites passed against isolated fixtures. Edge passed the dated queue and keyboard activation and handover checks, refresh recovery, and session expiry. Viewports checked were 375 × 812, 812 × 375, 1366 × 900, and 683 × 900 CSS pixels.

On the [live Vercel release](https://vercel.com/enezor/cup-queue/4LcPUq3r3hkhe2LkbfDpXoZDXoKs), `/api/health` and the staff sign-in page returned `200`. A signed-out request to the queue API returned `401` with `Cache-Control: no-store`. Signed-in production verification and the real LINE QR-to-handover walkthrough are pending on the café device.

### CQ-05 · Open the customer ticket from the Official Account

**Blocked by** CQ-01B and CQ-03.

1. On the deployed demo, use **รับคิว** inside LINE with two real test accounts. Each claims and reopens its own dated pickup. Check both directions of cross-account UUID reads and expect `404`.
2. With the identity adapter, simulate invalid and expired tokens, an invalid verification response, and temporary verifier unavailability. Expect `401` for invalid or expired credentials, no pickup authorization from invalid verification data, and `503` for a temporary outage. Verify Thai recovery.
3. Check that LIFF sends its ID token as a bearer credential and that credentials stay out of URLs and logs.

Capture the two-account results, status codes, and recovery UI.

### CQ-06 · Mark a pickup Ready and send its Thai LINE message

**Blocked by** CQ-04.

| Case | Steps and expected result |
| --- | --- |
| CQ-06.1 | Mark a Preparing pickup Ready and repeat while the adapter is held and after it finishes. Expect Ready and one notification committed together before the provider call. Exactly one initial attempt sends the saved recipient, Thai message with the display number, and retry key. |
| CQ-06.2 | Force the Ready-and-notification write to roll back in the test database. Expect neither change to survive and no push to start. In a successful run, hold the adapter open. Expect the customer read to see Ready while the original request awaits its bounded send. Verify the timeout is shorter than the lease. |
| CQ-06.3 | Return acceptance, temporary failure, unknown outcome, and permanent failure in separate runs. The committed Ready action returns `200` in each. Verify the server-derived delivery state, Thai dashboard feedback, customer Ready status, and ability to confirm handover. |
| CQ-06.4 | Force handover before lease acquisition, then after acquisition in a separate run. Expect no push in the first case. In the second, handover succeeds while the attempt finishes. Further attempts are blocked after pickup. |

Capture commit and push order, attempt and row counts, and the customer read during the held response. Run CQ-06A.3 for the late-result race once staff retry is available.

### CQ-06A · Retry an eligible Ready notification

**Blocked by** CQ-06.

| Case | Steps and expected result |
| --- | --- |
| CQ-06A.1 | Retry an unsent pending row, a temporary failure, an unknown outcome, and an interrupted attempt with an expired lease. Expect eligible retries to reuse the saved recipient, message, and retry key. Simulate a timeout after provider acceptance and then confirmed prior acceptance. Expect the notification to close as accepted with one modeled accepted message. |
| CQ-06A.2 | Start simultaneous retries while one holds a lease. Expect one attempt and `notification_in_flight` for a competing request blocked by the valid lease. During a held retry, check that the dashboard locks the retry control and still allows handover. |
| CQ-06A.3 | Let an attempt's lease expire, finish a later attempt, then release the old result. Expect the late attempt to leave the later result and lease untouched. In a separate run, expire a lease before the outgoing request. Expect the attempt to yield to saved state without sending. |
| CQ-06A.4 | Retry immediately before, at, and after 24 hours from the first lease claim. Also let the deadline pass after a later lease acquisition but before sending. Expect no push once the window ends and only that attempt's lease to be cleared. Verify a pending row with no first attempt has no deadline yet. |
| CQ-06A.5 | Try a missing pickup, missing notification on a Ready row, a valid lease, permanent failure, window closure, and prior acceptance. Try retrying a Picked up row with a previously accepted notification. Follow the HTTP matrix. Pickup status takes precedence over acceptance. The Thai dashboard updates from the returned row and derives control visibility from `canRetry`. |

Capture controlled times, lease and attempt results, conflict codes, and dashboard feedback.

### CQ-07 · Run the café demo from QR scan to handover

**Blocked by** CQ-05 and CQ-06A. **Requires** Deployed demo, two LINE test accounts, and a staff device.

1. On a 375 px phone in LINE, scan the café QR as A, add the Official Account, and tap **รับคิว**. Expect a dated pickup number and **รอพนักงานยืนยัน**. Reopen the same ticket and verify it is outside the active staff queue.
2. Open the staff page signed out, sign in, find A's dated number, and activate after simulated payment. Repeat activation. Expect one New row. Reopen on A's phone and verify the number is unchanged.
3. Move A's pickup to Preparing, then Ready, and repeat Ready. Expect **พร้อมรับแล้ว** on A's ticket and one Thai message in A's chat with the matching number, for example **ออเดอร์ #024 พร้อมรับที่เคาน์เตอร์แล้ว**. With B's separate ticket open, verify B receives no message for A's pickup.
4. Show the ticket or message at the counter and confirm handover. Expect the staff row to disappear and the customer ticket to show **รับสินค้าเรียบร้อยแล้ว**.
5. Run a separate fallback walkthrough with the test adapter and controlled clock. Verify Ready and handover without a received message, timeout and retry recovery, one open pickup per account, the daily counter reset, waiting expiration, and an activated pickup spanning midnight.
6. Check phone landscape, portrait tablet, and desktop at 200% zoom. Verify Thai text wraps, focus stays visible, and status is conveyed in text and announced once. Use the [UI review checks](UI_DESIGN.md#review-checks-for-implementation) for keyboard, touch, and screen reader behavior.

Record a result for each [demo acceptance check](REQUIREMENT.md#how-to-tell-the-demo-works). Record provider acceptance and actual phone receipt separately.

## HTTP contract checklist

Use otherwise-valid requests when testing each individual error. Check the [HTTP route contract](ARCHITECHTURE.md#http-routes) for the complete input and response schema.

| Route | Credential and input | Expected success |
| --- | --- | --- |
| `POST /api/customer/pickups` | LIFF bearer token, no body. | `201 { ticket }` with `Location: /api/customer/pickups/{pickupId}` on creation. `200 { ticket }` on reopen. |
| `GET /api/customer/pickups/{pickupId}` | LIFF bearer token and UUID. | `200 { ticket }` for the owner, including a closed pickup. |
| `POST /api/staff/session` | Matching origin and JSON with nonempty bounded username and password strings. | `204` with session cookie. |
| `DELETE /api/staff/session` | Matching origin, cookie if present, and no body. | `204` and cleared cookie, including absent or expired sessions. |
| `GET /api/staff/pickups` | Staff cookie and optional single number query. | `200 { pickups }`. Without a query, return today's waiting tickets and all active tickets. An empty queue returns an empty array. |
| `GET /api/staff/pickups/{pickupId}` | Staff cookie and UUID. | `200 { pickup }` including a closed pickup. |
| `PATCH /api/staff/pickups/{pickupId}` | Staff cookie, matching origin, UUID, and JSON action. | `200 { pickup, outcome }` with `applied` or `already_applied`. A saved Ready action stays successful if delivery fails. |
| `POST /api/staff/pickups/{pickupId}/ready-notification/retry` | Staff cookie, matching origin, UUID, and no body. | `200 { pickup }` after a retry attempt, including delivery failure, or if the pickup is Ready and the notification is already accepted. |

- **Validation.** Expect `400 invalid_request` for malformed JSON, invalid UUID or action, and invalid queries. For sign-in, exercise missing, empty, wrong-type, and over-limit fields. Expect `415 unsupported_media_type` when a JSON route receives another content type. Staff search trims whitespace, accepts ASCII digits with leading zeros and one optional leading `#` encoded as `%23`, and accepts integers from 1 through 2147483647. Test both limits, zero, overflow, repeat parameters, extra prefixes, decimals, and non-ASCII digits.
- **Credentials and origin.** Expect `401 unauthenticated` for missing, invalid, or expired protected credentials, `401 invalid_credentials` for rejected sign-in, `403 origin_not_allowed` for each staff write with missing or wrong origin, and `429 rate_limited` for throttled sign-in. Over HTTPS, the host-only `cupqueue_staff_session` cookie has `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, and a lifetime matching eight hours.
- **Ownership and data.** Expect `404 pickup_not_found` for missing or foreign customer pickups. Verify that the customer ticket exposes pickupId, issueDate, pickupNumber, and status. Verify that the staff row adds activatedAt, nextAction, and notification with state and canRetry when present. Check formats against the architecture. Both views omit LINE IDs, notification payloads, retry keys, attempt counts, and leases. Verify `Cache-Control: no-store` on credential and protected responses, including errors.
- **Conflicts.** Expect `409 transition_conflict` for stale or out-of-order actions. Retry conflicts use `pickup_not_ready`, `notification_unavailable`, `notification_in_flight`, `notification_failed`, or `retry_window_closed` as applicable. Verify that each conflict includes the current pickup alongside the error code. After an uncertain write, read the saved row by UUID.
- **Outages.** Simulate a known temporary database or identity verification outage for `503 temporarily_unavailable`. Simulate an unexpected server failure for `500 internal_error`. Verify the stable error shape and that internal diagnostics stay server-side.

## Results and sign-off

Use **Pass**, **Fail**, **Blocked**, or **Pending**. Name missing prerequisites for blocked cases. For failures, include steps, expected and actual results, and the defect link. Re-run after a fix and record the full available regression result.

| Ticket and case | Build and environment | Result | Evidence, defect, or blocker |
| --- | --- | --- | --- |
| CQ-__ |  | Pending |  |

Sign off each ticket after its acceptance checks and available repository checks pass. Demo sign-off requires the live walkthrough, confirmed phone receipt, a working in-app fallback, successful handover, and the documented edge cases. Keep any unresolved or blocked result visible in the handoff.

## A/B testing

A/B experimentation is deferred for the MVP. The release defines a single pickup flow and has no comparison variant or success metric. The two-account checks verify ticket ownership and message routing.
