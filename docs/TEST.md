# CupQueue QA test guide

Run these cases by test type. Use the case IDs in test reports and defects. Each case gives the steps and the expected result. Tests that need a simulated clock, database failure, or LINE response should run in an isolated test environment.

| Test type | What it checks |
| --- | --- |
| [Automated checks](#automated-checks) | Build, lint, formatting, and existing repository test suites |
| [Integration testing](#integration-testing) | PostgreSQL, ticket allocation, staff sessions, state transitions, and notification delivery |
| [API testing](#api-testing) | HTTP status codes, credentials, input validation, and response fields |
| [Browser testing](#browser-testing) | Customer and staff workflows, recovery, keyboard and touch, and responsive layouts |
| [Live LINE and café acceptance](#live-line-and-café-acceptance) | The real QR code, LIFF identity, actual LINE chat receipt, and handover |

## Test setup

1. Use Node.js 24 and Docker Desktop. From the repository root, run `npm ci`. For interactive local testing, run `npm run dev:local`. Open `/customer` and `/staff` on the URL printed by the command. Use the local staff credentials in the [setup guide](SETUP.md).
2. For automated database tests, create a fresh, isolated PostgreSQL database for each suite that needs one. Set `DATABASE_URL` to that test database and run `npm run db:migrate`. Give the test command the same URL through its suite-specific variable in the table below. Use a new migrated database when rerunning a suite that expects empty tables.
3. Use separate LINE sessions for customers A and B in the live checks and a separate staff browser session. The ordinary local customer page opens as synthetic A. For local API ownership cases, use the loopback-only verifier with synthetic bearer tokens `cq03-local-a` and `cq03-local-b`. Use injected LINE delivery outcomes in the integration harness.
4. For dated fixtures, use `Asia/Bangkok`. Record the issue date, display number, and UUID. Use the date and number when selecting a row as staff and the UUID when calling a ticket API. Use the suite's controlled clock and separate database connections for races.
5. For live checks, use the stable demo HTTPS URL, a staff device, and two test phones or LINE accounts that have added the test Official Account. Follow the [demo setup guide](SETUP.md#connect-the-official-account).

## Automated checks

Run the commands from the repository root. Successful suites exit with code 0 and report zero failed tests. The suite names describe what is implemented today. The later sections also list coverage to exercise manually or through the relevant test harness.

| Case | Steps | Expected result |
| --- | --- | --- |
| AUTO-01 · Repository checks | 1. Run `npm run format:check`. 2. Run `npm run lint`. 3. Run `npm run build`. | All commands complete successfully and the production build generates the app routes. |
| AUTO-02 · LINE identity verification | Run `npm test`. No database is required. | The verifier accepts the correct verified identity, rejects invalid claims or a malformed verification response, and distinguishes rejection from service failure. |
| AUTO-03 · Staff HTTP and sessions | Build first. Set `CQ02_TEST_DATABASE_URL` and run `npm run test:staff`. Free ports 3310 and 3311 for the two test instances. | Staff sign-in, shared throttling, cookie and session behavior, protected pickup reads, and staff HTTP contracts pass against PostgreSQL. |
| AUTO-04 · Customer HTTP and allocation | Stop other dev processes for this checkout. Set `CQ03_TEST_DATABASE_URL` and run `npm run test:customer`. Free port 3312 for the test instance. | Concurrent customer claims, request validation, ownership, response fields, and allocation persistence pass against PostgreSQL. |
| AUTO-05 · Bangkok midnight | Set `CQ02A_TEST_DATABASE_URL` and run `npm run test:expiration`. | The controlled-clock tests pass for expiration, replacement, and activated pickups that stay open across midnight. |
| AUTO-06 · Queue and LINE delivery | Set `CQ_QUEUE_TEST_DATABASE_URL` and run `npm run test:queue`. | Queue actions, PostgreSQL persistence, notification rollback, timed sends, retry behavior, and LINE adapter responses pass with fixture data. |

## Integration testing

Exercise queue operations with server-issued principals. Use read-only SQL to confirm stored results. For rollback cases, inject the write failure in the test harness and remove it before rerunning.

### Database, identity, and sessions

| Case | Steps | Expected result |
| --- | --- | --- |
| INT-01 · Fresh database | 1. Apply migrations to an empty database. 2. Start the app with that database. 3. Call the health route, claim a pickup, and sign in as staff. | Migrations complete. Health reports `ok`, a pickup is stored, and a staff session is created. |
| INT-02 · Pickup constraints | In a disposable fixture, attempt to store a zero counter, a zero pickup number, a duplicate number on one date, and a second open ticket for the same LINE account. Insert the same number on a different date for another account. | PostgreSQL rejects each invalid write and allows the same display number on another date. |
| INT-03 · Concurrent allocation and rollback | 1. Send five simultaneous claims for A. 2. Claim concurrently for other distinct accounts. 3. Reconnect and read the saved tickets. 4. On an unused date, force the ticket insert to fail after allocation. | A has one open row and one UUID. Distinct accounts get distinct numbers on the same date. Committed rows survive reconnecting. The failed claim leaves neither a ticket nor a counter change. |
| INT-04 · Midnight and replacement race | 1. Create a waiting ticket for A and an activated ticket for B just before midnight. 2. Advance to the next Bangkok date without traffic. 3. Race a read of A's original UUID against a claim for A on separate connections. 4. Reopen B's ticket. | A's old ticket is saved as expired and remains readable by its original UUID. A gets one new open ticket, numbered `#001` on an empty date. Repeating the claim returns that replacement. B keeps the original activated UUID and issue date. |
| INT-05 · Verified principals | 1. Call protected queue operations without a server-issued principal. 2. Retry with a verified principal. 3. Revoke the staff session and try the protected staff call again. | Unissued principals and the revoked staff session are denied. An authorized principal can perform its operations within its scope. |
| INT-06 · Staff session storage and rotation | 1. Sign in, then sign in again while presenting the first session. 2. Compare the rows and verify the original token against the server. 3. Test the new session beyond eight hours and sign out with a valid session in a separate run. | The database stores a token hash and expiry. Sign-in replaces the presented session. Expired, replaced, and signed-out sessions cannot authorize protected operations. |
| INT-07 · Shared sign-in throttling | 1. Alternate incorrect passwords between two app instances against the same database. 2. Attempt another sign-in after five failures in the 15-minute window. 3. Allow the window to end, then sign in successfully. Also test a successful sign-in before hitting the limit in a fresh run. | Both instances share the failure count. The next attempt is throttled until the window ends. A successful sign-in resets the count. |

### Queue transitions

| Case | Steps | Expected result |
| --- | --- | --- |
| INT-08 · Dated lists and lookup | 1. Seed today's waiting rows out of order, current and older active rows with the same display number, yesterday's matching row, and older closed rows. 2. Read the open queue and look up the number. 3. Repeat after Bangkok midnight. | Today's waiting list sorts by number. Active rows sort by activation time, then UUID, and remain active across midnight. Lookup returns qualifying matches from today, yesterday, and older active pickups, newest issue date first. The open queue omits closed and past-date waiting rows. |
| INT-09 · Late activation | Create separate waiting fixtures dated yesterday. Look up one through the number search and try to activate the other. | Both operations persist expiration for their respective fixture. Activation returns a conflict with the expired row. |
| INT-10 · Repeat, race, and skip actions | 1. Race two activation requests on a waiting ticket. 2. Start preparing and repeat that action. 3. Try to confirm pickup before Ready. 4. On a Ready ticket, confirm pickup, repeat it, then read the ticket by UUID. | Activation applies once with a stable timestamp. Repeating an action whose target is the current status returns `already_applied`. An out-of-order action returns the current row unchanged. A handed-over ticket leaves the active queue and remains readable as Picked up. |

### Ready notifications and retries

| Case | Steps | Expected result |
| --- | --- | --- |
| INT-11 · Ready commit and duplicate sends | 1. Mark a Preparing pickup Ready using a held LINE response. 2. Read the customer ticket while the request is pending. 3. Repeat the Ready action while sending and again after release. 4. Inspect the recorded push. | Ready and one notification commit together before the push. The ticket shows Ready while the original request waits for its bounded send attempt. Only one initial push uses the saved recipient, Thai message with the display number, and retry key. |
| INT-12 · Ready rollback | Force notification insertion to fail during the Ready transaction. Read the pickup and notification tables and inspect adapter calls. | The pickup remains Preparing. No notification row is saved and no push starts. |
| INT-13 · Provider outcomes | Use a fresh Preparing ticket for each LINE adapter result. Simulate acceptance, temporary failure, an unknown outcome such as a timeout, and permanent failure. Inspect the returned pickup and try handover. | The pickup stays Ready until handover. The notification state is respectively `accepted`, `retryable`, `unknown`, or `failed` while inside the retry window. Retry is available for temporary or unknown outcomes. Handover remains available. |
| INT-14 · Handover during delivery | 1. In one run, confirm pickup after Ready is committed but before a lease is acquired. 2. In another run, confirm pickup after lease acquisition while the send is held. 3. Attempt another send after handover. | The first run sends nothing. In the second, handover succeeds while the attempt finishes. Further attempts after pickup are rejected. |
| INT-15 · Retry and prior acceptance | 1. Retry separate Ready fixtures that are pending with no attempt, temporarily failed, unknown, and interrupted with an expired lease. 2. Simulate a lost response after LINE accepts the request. Retry and have the adapter report prior acceptance. | Every eligible attempt reuses the saved recipient, message, and retry key. Prior acceptance closes the notification as accepted with one modeled accepted message. |
| INT-16 · Concurrent retries | Start two retries for one Ready ticket. Hold the first response while the second checks eligibility. | One send acquires the lease and starts. The competing request returns `notification_in_flight` while the lease is valid. |
| INT-17 · Lease expiration and stale results | 1. Let the first lease expire, finish a later attempt, then release the first result. 2. In a separate run, expire a lease after acquisition but before the push begins. | The old result cannot overwrite the later result or clear its lease. The attempt with an expired lease yields to saved state without pushing. The outgoing send timeout is shorter than the lease. |
| INT-18 · 24-hour retry window | With a controlled clock and fresh fixtures, retry just before, exactly at, and just after 24 hours from the first lease claim. Also pass the deadline between acquiring a later lease and starting the send. Include a pending fixture with no first attempt. | Before the deadline, an otherwise eligible retry can send. At or after the deadline, no new send starts. If the deadline passes after lease acquisition, the attempt clears only its own lease. A pending notification with no first attempt has no deadline. |

## API testing

Use an HTTP client against the isolated app. For customer calls, send `Authorization: Bearer <test-token>`. For staff calls, use the test session cookie. For staff writes, send `Origin` matching `APP_ORIGIN` exactly. When exercising an error, keep all other request inputs valid so the result identifies the condition under test.

For example, with `npm run dev:local` running on port 3000, claim a ticket for synthetic customer A and inspect both the headers and response body. Use the number and UUID from the response in the follow-up checks.

```powershell
curl.exe -i -X POST -H "Authorization: Bearer cq03-local-a" http://localhost:3000/api/customer/pickups
```

### HTTP contract checklist

Use the [HTTP contract](ARCHITECHTURE.md#http-routes) for field formats and the [notification retry matrix](#notification-retry-matrix) for delivery conflicts.

| Case | Steps | Expected result |
| --- | --- | --- |
| API-01 · Claim and reopen | 1. On an empty Bangkok date, send an authenticated `POST /api/customer/pickups` with no body. 2. Repeat with the same account. 3. Read the UUID with `GET /api/customer/pickups/{pickupId}`. | The first call returns `201 { ticket }`, a `Location` pointing to the ticket route, and pickup number 1 in `waiting_for_activation`. Both later calls return `200 { ticket }` with the same UUID. The read allocates no pickup. |
| API-02 · Customer ownership | Read A's ticket with A's token, with B's token, and with a valid UUID that has no row. Repeat A's read after the ticket closes. | A gets `200`, including for the closed ticket. B and the missing UUID get `404 pickup_not_found` with the same error shape. |
| API-03 · Staff sign-in and sign-out | 1. Send valid credentials as JSON to `POST /api/staff/session`. 2. Inspect the response cookie. 3. Send a bodyless `DELETE /api/staff/session` with the cookie, then repeat with an expired cookie and with no cookie. 4. Try the original cookie on a protected read. | Sign-in returns `204` with the host-only `cupqueue_staff_session` cookie. On HTTPS it has `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, and an eight-hour lifetime. Sign-out returns `204` with a cleared cookie each time. The original cookie is rejected. |
| API-04 · Missing, invalid, or expired credentials | Call each protected customer and staff route with missing and invalid credentials, then repeat with expired credentials. Send validly formatted but incorrect staff credentials to the sign-in route. | Protected routes return `401 unauthenticated`. Rejected sign-in returns `401 invalid_credentials`. A throttled sign-in returns `429 rate_limited`. Invalid or malformed LINE verification data never grants access. |
| API-05 · Staff origin checks | With otherwise-valid input, call staff sign-in, sign-out, pickup PATCH, and notification retry with no `Origin`, with a different origin, and with the configured origin. | Missing or wrong origin returns `403 origin_not_allowed` and leaves the session, pickup, and notification unchanged. Matching origin allows the request to proceed. |
| API-06 · Staff list and detail | Call `GET /api/staff/pickups` without a query on a populated queue, then on an empty queue. Read an existing, closed, and missing pickup by UUID. | The list returns `200 { pickups }` with today's waiting pickups followed by all active pickups. An empty list returns `200 { pickups: [] }`. Existing and closed UUIDs return `200 { pickup }`. A missing UUID returns `404 pickup_not_found`. |
| API-07 · Staff number search | 1. Seed multiple dates with display number 24. 2. Run `GET /api/staff/pickups?number=24`, then use `024`, `%23024`, and URL-encoded surrounding spaces. 3. Try 1, 2147483647, and a valid number with no matches. | Equivalent forms return the same dated matches, newest issue date first. Both boundaries are accepted. A valid number with no matches returns `200 { pickups: [] }`. |
| API-08 · Bad input and content type | 1. Use malformed UUIDs on customer and staff detail and mutation endpoints. 2. Send unknown, repeated, or extra staff search parameters and number values such as empty text, 0, overflow, decimals, extra prefixes, and non-ASCII digits. 3. Try malformed JSON, missing or invalid fields, or an unknown action on JSON routes. Include empty, wrong-type, and over-limit sign-in fields. 4. Send an unexpected body to claim, sign-out, and retry. 5. Use a non-JSON content type on sign-in and PATCH. | Invalid values, malformed JSON, and unexpected bodies produce `400 invalid_request`. The wrong content type on a JSON route produces `415 unsupported_media_type`. Bad requests leave stored state unchanged. |
| API-09 · Staff pickup actions | Call `PATCH /api/staff/pickups/{pickupId}` with `{ "action": "activate" }`, then `start_preparing`, `mark_ready`, and `confirm_pickup` in order. Repeat each action while its target status is current. Try to skip a step and try a missing UUID. Use a simulated push failure for one Ready request. | A valid action returns `200 { pickup, outcome }` with `applied`. A repeat returns `already_applied`. Skipping a step returns `409 transition_conflict` and the current pickup. A missing UUID returns `404 pickup_not_found`. A committed Ready action returns `200` even when the push fails. |
| API-10 · Response fields and caching | Inspect successful and rejected pickup and credential calls. Compare the protected list with the rows initially rendered at `/staff` when signed in. Check the customer request headers, URLs, and logs for credential handling. | Credential and protected responses include `Cache-Control: no-store`, including errors. Customer tickets contain `pickupId`, `issueDate`, `pickupNumber`, and `status`. Staff rows add `activatedAt`, `nextAction`, and `notification` with `state` and `canRetry` when present. Neither view exposes LINE IDs, message payloads, retry keys, attempt counts, or leases. The initial dashboard agrees with the list API. LIFF sends its ID token as a bearer credential, and credentials stay out of URLs and logs. |
| API-11 · Failure mapping | Simulate a known temporary database or LINE identity verification outage, then simulate an unexpected server failure. Retry after restoring the dependency. | Protected routes return `503 temporarily_unavailable` for temporary failures and `500 internal_error` for unexpected failures. The JSON error uses `{ "error": { "code": "…" } }` and omits internal diagnostics. Calls recover once the dependency is available. |
| API-12 · Health endpoint | Call `GET /api/health` with the database available, then simulate a database outage in the isolated app. | The route returns `200 { "status": "ok" }` or `503 { "status": "unavailable" }` respectively, with `Cache-Control: no-store`. |

### Notification retry matrix

Set up each condition independently. With an authorized staff session and matching origin, send a bodyless `POST /api/staff/pickups/{pickupId}/ready-notification/retry`. Check the JSON response and the adapter's send count. A `409` includes both `error.code` and the current `pickup`. A `404` returns the error without a pickup.

| Case | Fixture or action | Expected result |
| --- | --- | --- |
| API-13 · Eligible notification | Use a Ready ticket with an eligible notification. Repeat with a provider failure. | `200 { pickup }` after the attempt, with the returned delivery state and retry availability. |
| API-14 · Already accepted | Use a Ready ticket whose notification was accepted. | `200 { pickup }` and no additional send. |
| API-15 · Missing pickup | Use an unused, valid pickup UUID. | `404 pickup_not_found` and no send. |
| API-16 · Missing notification | Use a Ready pickup without a notification row. | `409 notification_unavailable` and no send. |
| API-17 · In-flight notification | Use a Ready pickup with an active send lease. | `409 notification_in_flight` and no additional send. |
| API-18 · Permanent failure | Use a Ready pickup whose notification has permanently failed. | `409 notification_failed` and no send. |
| API-19 · Closed retry window | Use a Ready pickup with a retryable notification at or beyond the 24-hour deadline and no active lease. | `409 retry_window_closed` and no send. |
| API-20 · Pickup is no longer Ready | Use a Picked up ticket whose notification was previously accepted. | `409 pickup_not_ready` and no send. The pickup state takes precedence over the earlier LINE acceptance. |

### Optional LINE smoke endpoint

| Case | Steps | Expected result |
| --- | --- | --- |
| API-21 · Disabled and invalid inputs | On an isolated test deployment, call `POST /api/line-smoke` with the feature disabled. Enable test settings and retry with a missing or invalid LINE bearer token, a malformed body or retry UUID, and an incorrect smoke code in separate calls. | Disabled returns `503 unavailable`. An invalid identity returns `401 invalid_identity`, malformed input returns `400 invalid_request`, and an incorrect code returns `403 invalid_code`. The endpoint uses `{ "status": "…" }` and `Cache-Control: no-store`. |
| API-22 · Smoke push outcomes | On a test deployment with the smoke feature enabled, submit a verified test account token and a valid code with a UUIDv4 retry key. Exercise accepted and failed push responses in the test setup. | The endpoint returns `200 accepted` or `502 push_failed`. Provider acceptance is recorded separately from receipt on the phone. |

## Browser testing

Use the local app with the synthetic customer and staff account. For fault cases use an isolated fixture or a browser network override. The [design brief](UI_DESIGN.md) contains the Thai copy. English descriptions below identify the same controls.

| Case | Steps | Expected result |
| --- | --- | --- |
| UI-01 · Ticket claim and reopen | Open `/customer`. Record the number and date. Close the page and reopen it. Use **Refresh status** (**อัปเดตสถานะ**). | The first screen shows the dated ticket and **Waiting for staff confirmation**. Reopening and refreshing keep the same number and date. |
| UI-02 · Customer recovery | On a loaded ticket, interrupt the refresh request, then restore the connection and use **Try again** (**ลองอีกครั้ง**). In a separate run, open the deployed customer page outside LINE or simulate an unavailable verifier. | Refresh failure keeps the last confirmed ticket visible with a Thai error. Retry updates the same ticket. LINE identity failure guides the customer back to **Get a queue number** in the café chat. |
| UI-03 · Expired or closed ticket | Load a waiting ticket before Bangkok midnight and refresh it after the test clock crosses midnight. Inspect the original ticket before using **Get a new queue number** (**รับคิวใหม่**). Repeat from a ticket that staff marked Picked up. | The previous ticket shows the appropriate expired or picked-up state. Refresh does not allocate a ticket. The explicit button opens a new ticket. |
| UI-04 · Staff sign-in and session expiry | 1. Open `/staff` signed out. 2. Try incorrect credentials. 3. Sign in using keyboard Enter, then repeat using touch in a fresh session. 4. Expire the session and refresh the visible queue. | Signed-out visitors see the form without queue data. A rejected login keeps the username and shows a Thai error. Successful sign-in opens the queue. Session expiry clears protected data and returns to sign-in. |
| UI-05 · Open queue and search | Seed today's waiting list and older active rows, including the same number on two dates. Search for that number, search for a missing number, and clear the filter. Test both lists with no rows. | Both lists show dated rows in the expected order. Search filters the open rows, an empty match shows the Thai no-results state, and clearing it restores the lists. Empty lists show their individual messages. |
| UI-06 · Staff workflow and focus | With a waiting pickup, tab to **Confirm queue number** and activate it after simulated payment. Start preparing, mark Ready, and confirm pickup. While a retry is held on another row, try handover. | The activated row appears once in the active list and focus follows it. After handover, the row disappears and focus moves to the next active row or queue heading. A retry in progress locks that retry control while handover remains available. |
| UI-07 · Refresh and uncertain saves | Open two staff tabs, then create a customer pickup and refresh. Interrupt a later refresh and recover. Also simulate an initial load failure. Finally, let a staff mutation commit but interrupt the response. | The new ticket appears on refresh. An interrupted refresh preserves confirmed rows and can be retried. Initial load failure offers recovery. After an uncertain save, the dashboard checks the saved row by UUID before enabling another action. |
| UI-08 · Notification feedback and fallback | Use the adapter to simulate a slow send, an unknown outcome, and a permanent failure. Retry an eligible notification. Refresh the customer ticket and hand over without a received LINE message. | Thai feedback matches the saved delivery state. Retry appears only when the server returns `canRetry` and disappears when it is no longer eligible. The customer ticket can show Ready and staff can complete pickup without a chat message. |
| UI-09 · Responsive and accessible interaction | Test 375 px portrait, phone landscape, portrait tablet, and desktop at 200% zoom. Repeat activation and handover by keyboard and touch. Use a screen reader to check a status change. | No horizontal scrolling or clipped Thai copy. The focus indicator is visible, the tab order follows the screen, and controls are usable by touch. Status is conveyed in text and each change is announced once. |

## Live LINE and café acceptance

Use the test Official Account and the café's demo environment. Keep the chat open for account A and account B so you can verify the recipient. Use the [demo acceptance criteria](REQUIREMENT.md#how-to-tell-the-demo-works) to check the full flow.

| Case | Steps | Expected result |
| --- | --- | --- |
| LIVE-01 · Deploy and check access | Open the stable HTTPS URL on a phone. Call `/api/health`. Open `/staff` signed out, then sign in on the café device. | The home page loads, health returns `200` with `{ "status": "ok" }`, signed-out visitors see the form, and the café device displays the protected queue after sign-in. |
| LIVE-02 · Verify LINE configuration and receipt | Confirm the LINE Login and Messaging API channels share the same provider and the LIFF app uses `openid`. When the optional LINE smoke page is enabled, open its LIFF link, submit the test code, and check the phone's café chat. | The LINE account verifies against the configured channel. The screen reports that LINE accepted the request and the test phone actually receives the Thai smoke message. Record both results. |
| LIVE-03 · Scan QR and verify ownership | As A, scan the café QR, add the Official Account, and tap **Get a queue number** (**รับคิว**). Reopen it. Repeat as B. In the authorized test environment, check each account's access to the other account's ticket through the customer API. | Each account receives its own dated pickup number and sees the same open ticket on reopening. Each cross-account read returns `404 pickup_not_found`. |
| LIVE-04 · Counter service and notification | Find A's dated ticket on the staff device. Activate it after simulated payment, repeat activation, start preparing, then mark Ready. Repeat Ready through the authenticated staff API before handover. Inspect both test chats. | Activation creates one active row and A keeps the same number. The Ready repeat returns `already_applied`. A's ticket shows Ready and A gets one Thai message with the correct number. B receives no message for A's pickup. |
| LIVE-05 · Handover | Show A's number from the ticket or message at the counter. Hand over the order and mark it Picked up. Refresh A's ticket. | The row disappears from the staff queue. A's original ticket shows **Pickup complete** (**รับสินค้าเรียบร้อยแล้ว**). |

Repeat the fallback and midnight scenarios in the isolated app using UI-08, INT-04, and INT-18 for deterministic results.

## Results and sign-off

Use **Pass**, **Fail**, **Blocked**, or **Pending**. Record the build, environment, migration version, device or browser, and relevant fixture or clock details. For failures, capture the actual result, expected result, and a defect link. For blocked cases, record the missing prerequisite. Redact credentials, raw cookies, LINE user IDs, retry keys, and connection strings.

| Case ID | Build and environment | Result | Evidence, defect, or blocker |
| --- | --- | --- | --- |
| Example: API-02 | Build and test environment | Pending | Attach redacted responses for A and B. |

For release sign-off, confirm the repository checks and applicable regression cases, then complete the live QR-to-handover flow. Record actual LINE receipt and fallback without a chat message as distinct results.

### Previous release evidence

On 18 December 2026, build `5a6cbdf` passed the local production build, lint, formatter, LINE identity, staff and customer HTTP, queue, and expiration checks. Edge passed dated queue, keyboard activation and handover, refresh recovery, and session expiry checks at 375 × 812, 812 × 375, 1366 × 900, and 683 × 900 CSS pixels.

On the [recorded Vercel release](https://vercel.com/enezor/cup-queue/4LcPUq3r3khhe2LkbfDpXoZDXoKs), health and the staff sign-in page returned `200`, and signed-out queue access returned `401` with `Cache-Control: no-store`. Signed-in production verification and the real QR-to-handover walkthrough were still pending in that handoff.

A/B testing is outside the first release. The two-account cases check identity isolation and message routing.
