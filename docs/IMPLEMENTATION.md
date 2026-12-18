# CupQueue implementation plan

Deliver one Thai pickup queue for the café. Customers get a pickup number inside LINE, order and pay at the counter, and use their ticket or Ready message to collect their order. Staff share one café sign-in. Deploy one Next.js and TypeScript app on Vercel with Neon PostgreSQL.

Use [REQUIREMENT.md](REQUIREMENT.md) for product acceptance, [CONTEXT.md](CONTEXT.md) for pickup terminology, [ARCHITECHTURE.md](ARCHITECHTURE.md) for server responsibilities and persistence, its [HTTP route contract](ARCHITECHTURE.md#http-routes) for browser behavior, [UI_DESIGN.md](UI_DESIGN.md) for Thai copy and interaction, and [AGENTS.md](../AGENTS.md) for implementation conventions.

Follow the [setup and café demo guide](SETUP.md) for the owner-managed deployment, Official Account menu, QR, and live device checks.

The repository implements the staff dashboard, customer LIFF flow, Ready message, and delivery retry from CQ-04 through CQ-06A. Local verification uses `npm run test:queue`, `npm run test:staff`, `npm run test:customer`, and `npm run test:expiration` with isolated migrated PostgreSQL databases. The deployed two-account LIFF and QR-to-handover walkthrough is pending.

## Delivery phases and acceptance

| Phase | Deliverable | How to verify it | Prerequisites and owner decisions |
| --- | --- | --- | --- |
| 1. Set up the app and check LINE (CQ-01, CQ-01A, CQ-01B) | The app runs locally and over HTTPS, connects to PostgreSQL, and can send a LINE test message. | Open the demo on a phone, check `/api/health`, and confirm the phone receives the test message. | The demo checks passed. **Ask the owner** to confirm the account administrators and live-use budget in the [technical requirements](ARCHITECHTURE.md#technology-choices). |
| 2. Open tickets and sign staff in (CQ-02, CQ-03, CQ-02A, CQ-05) | Customers get their own dated tickets, staff can sign in, and waiting tickets expire at Bangkok midnight (PR-01 through PR-03). | Check reopening, cross-account access, sessions, and midnight expiration. Verify LIFF on phones with two real LINE accounts. | The live check needs two LINE test accounts and the café's **Get a queue number** menu item. |
| 3. Work the queue and send Ready notifications (CQ-04, CQ-04A, CQ-06, CQ-06A) | Staff can activate, prepare, notify, retry, and hand over pickups (PR-04 through PR-07). | Check dated rows, duplicate actions, failed sends, and handover during a retry. Verify the signed-in production dashboard on the café device. | The signed-in production check needs the café's device and staff credentials. |
| 4. Run the QR-to-handover demo (CQ-07) | Record the café's end-to-end acceptance results and confirm receipt on the test phone. | Follow the [demo setup guide](SETUP.md) and record results in the [test handoff](TEST.md). Capture LINE's acceptance and actual phone receipt as distinct results. | **Ask the owner** which café device and LINE test accounts to use and who will sign off. |

Use the ticket dependencies below to determine which work can run in parallel. Before launch, confirm the [success measures](REQUIREMENT.md#features-and-acceptance-criteria), [fallback for customers without LINE](APP_FLOW.md#errors-and-recovery), [logo and café name](UI_DESIGN.md#design-overview), and [data retention](BACKEND_SCHEMA.md#data-access-and-permissions) with the owner.

## Ticket order and verification

Keep each ticket to one reviewable commit and run its acceptance checks before handing it off. A ticket can start when its listed blockers are complete. The hosting and LINE checks can run alongside local feature work after CQ-01. Use test adapters for local identity and delivery outcomes and PostgreSQL for queue and session behavior.

For each ticket, run the repository's formatter, linter, and build as they become available. Exercise queue behavior through its public interface with PostgreSQL and a controlled Bangkok clock where needed. Exercise authentication, input validation, response mapping, and recovery through HTTP, and check authorization on direct server calls that read protected data. Apply the relevant UI review checks as each workflow becomes available.

### CQ-01 · Run CupQueue locally

**Blocked by** None.

Set up the Git repository and a single strict TypeScript Next.js app with the supported local run, check, and database migration commands documented.

- [x] A fresh checkout can install dependencies, start the app, and pass formatting, lint, and production build checks.
- [x] Local setup documents configuration and how to run migrations against a development or test database. Credentials stay in server-side configuration.

### CQ-01A · Open the demo app over HTTPS

**Blocked by** CQ-01.

Deploy the app at a stable Vercel HTTPS URL and connect it to the demo Neon database.

- [x] The deployed app opens from a phone. A server-side connection check confirms that the deployment can reach the configured Neon database.
- [x] Document the deployment, migration, and server-side configuration steps so the demo can be redeployed.

### CQ-01B · Verify LINE identity and message receipt

**Blocked by** CQ-01A. **Requires** Access to the LINE channels and a test account that has added the Official Account.

Check the LINE integration on the demo URL early. Configure LIFF with the `openid` scope and confirm that the LINE Login and Messaging API channels share the same provider.

- [x] The test customer opens the HTTPS endpoint in LINE. The server verifies the LIFF ID token for the configured channel and validates the verification response.
- [x] Send a Thai test push to the verified subject and confirm receipt on the test phone. Record the setup and result in the demo runbook.

### CQ-02 · Sign in to CupQueue as staff

**Blocked by** CQ-01.

Let staff enter and leave the protected staff area using the shared café login. Store sessions in PostgreSQL and use the session routes and cookie contract from the architecture.

- [x] The Thai sign-in form works by keyboard and touch. Valid credentials open the protected staff area. Rejected credentials keep the username and show the Thai error. Verify shared login throttling across app instances.
- [x] Sign-in replaces a presented session and stores only a fresh token's hash with an eight-hour expiry. Protected staff requests verify the session each time. Signed-out and expired sessions cannot read protected data through HTTP or direct server calls.
- [x] Sign-in and sign-out enforce the configured origin. Verify the cookie attributes, sign-out invalidation, idempotent sign-out with an absent or expired session, and uncached credential and protected responses.

### CQ-03 · Claim, reopen, and refresh a pickup number

**Blocked by** CQ-01.

Build the Thai customer ticket through the claim and read routes, using a test identity verifier locally. Start the pickup schema and queue interface with server-issued customer principals, a Bangkok daily counter, and one open pickup number per verified LINE account.

- [x] A new customer sees a dated pickup number in Waiting for activation. The first claim on an empty Bangkok date issues **#001**. Reopening returns the same open ticket. The number stays in place during status refresh, and a failed refresh keeps the last confirmed ticket visible.
- [x] Concurrent claims for one customer return one ticket. Concurrent claims for different customers allocate distinct numbers on the same date. A committed ticket remains available after reconnecting.
- [x] Verify `201` with `Location` on creation, `200` on reopen, and status refresh by UUID without allocation. Missing or invalid credentials fail, another account's pickup UUID returns `404`, and protected responses use `Cache-Control: no-store`. Verify that ticket responses omit LINE identities and internal delivery data.

### CQ-02A · Replace an expired waiting ticket after Bangkok midnight

**Blocked by** CQ-03.

Show the Thai Expired state on the original ticket and let the customer explicitly get a new number. Apply expiration in the queue using the Bangkok date.

- [x] With a controlled clock, cross midnight without any traffic. The first applicable operation persists expiration of the waiting ticket. The ticket read still returns the expired ticket by ID. The claim route can issue a new ticket from the new day's counter.
- [x] Visit an expired ticket and verify the customer can tap **รับคิวใหม่**. A status refresh alone allocates nothing. An activated pickup seeded before midnight stays open on its original issue date.
- [x] Verify expiration during concurrent claim and read. CQ-04 covers the same boundary during staff lookup and activation.

### CQ-04 · Find, activate, prepare, and hand over pickups

**Blocked by** CQ-02, CQ-02A.

Build the Thai staff dashboard with pickup activation after payment, preparation, and handover. The number lookup API accepts a displayed pickup number and returns dated matches. CQ-04A supersedes the original search-first dashboard. CQ-06 connects Preparing to Ready.

- [ ] The lookup API accepts **24**, **024**, and **#024** and returns dated matches from today and yesterday plus older active pickups. Staff can tell same-number pickups apart. Waiting pickups past Bangkok midnight expire on lookup or attempted activation. Activated pickups stay active across midnight.
- [ ] Staff can activate and advance a pickup using its UUID and the action supplied by the queue. Active rows sort oldest activation first with pickup ID breaking ties. Search results sort newest issue date first. Confirming handover removes the row from the list and leaves it readable by ID. Verify the Thai flow by keyboard and touch, including repeated activation and focus after handover.
- [ ] Verify signed-out access, per-request staff authorization, origin enforcement, UUID/query/JSON validation, and the contracted response codes. Duplicate actions return `already_applied`. Stale or out-of-order actions return a conflict with the current row. After an uncertain write, the dashboard fetches the saved row before enabling another action. Session expiry clears protected data and returns to sign-in.

### CQ-04A · Work the full open queue from the staff dashboard

**Blocked by** CQ-04 (staff access and pickup actions).

Show today's waiting tickets and all active pickups when staff open the dashboard. Staff confirm payment and advance pickups directly from their dated rows.

- [x] Today's waiting pickups appear in number order. Active pickups retain activation order across Bangkok midnight. Completed and expired rows stay out of the open queue.
- [x] The Thai dashboard offers direct activation, pickup actions, and eligible LINE retries. A pickup appears in one list, and keyboard focus follows the row after activation or moves to a nearby row or heading when a row disappears.
- [x] Initial rendering and the refresh endpoint use the same protected queue read. Local checks cover no-store responses, refresh recovery, session expiry, and mobile and desktop layouts.
- [x] Deploy to the linked Vercel project and check public health, staff sign-in, and signed-out queue protection.
- [ ] On the café device, sign in to the live dashboard and complete the signed-in production walkthrough.

### CQ-05 · Open the customer ticket from the Official Account

**Blocked by** CQ-01B, CQ-03.

Connect the café QR and **รับคิว** entry point to the customer page. Initialize LIFF and send its ID token as a bearer credential to the customer routes. Wire the production verifier to the queue through the server-issued customer principal.

- [ ] On a phone in LINE, two real test accounts can independently claim and reopen their own dated ticket. Neither account can read the other's ticket by ID.
- [ ] Verify `401` for invalid or expired tokens and `503` for temporary verification outages. Check the Thai recovery UI and keep credentials out of URLs and logs.

### CQ-06 · Mark a pickup Ready and send its Thai LINE message

**Blocked by** CQ-04.

Let staff mark a Preparing pickup Ready. Save Ready and one pending notification together, then await one bounded LINE attempt in the same HTTP request after commit. Use the LINE push seam for the production and test adapters.

- [ ] The attempt claims the send lease in a transaction that also checks Ready eligibility. The adapter sends the saved recipient, Thai message with the display number, and retry key. A duplicate Ready action produces one notification record and one initial attempt.
- [ ] Hold the adapter open and verify the customer can see Ready while the send is in flight. Test acceptance, temporary failure, unknown outcome, and permanent failure. The saved Ready action returns success even when delivery fails. Staff see the server-derived delivery state in Thai and can still confirm handover.
- [ ] If pickup wins before lease acquisition, no send starts. If pickup completes after acquisition, handover succeeds while the attempt finishes. Verify the outgoing timeout is shorter than the lease and an old attempt cannot overwrite a later result.

### CQ-06A · Retry an eligible Ready notification

**Blocked by** CQ-06.

Let staff retry through the dashboard using the queue's `canRetry` value. Reuse the saved recipient, message, and retry key. Keep pickup available while the retry runs.

- [ ] A pending unsent row, a temporary or unknown outcome, and an interrupted attempt with an expired lease can be recovered while eligible. A timeout after provider acceptance followed by confirmed prior acceptance closes the retry as accepted. Concurrent clicks can acquire only one lease.
- [ ] Verify that retry eligibility is checked with lease acquisition and that the deadline and lease are checked again before sending. The 24-hour window starts at the first lease claim. A lease that expires before sending yields to the current saved state. A stale attempt can clear or update only its own lease.
- [ ] Check the retry route's success and conflict responses, including prior acceptance, a missing notification, a valid lease, permanent failure, the closed retry window, and pickup before retry. A picked-up row returns a conflict even if LINE previously accepted the notification. The Thai dashboard updates from the returned row and removes the retry control when it becomes unavailable.

### CQ-07 · Run the café demo from QR scan to handover

**Blocked by** CQ-04A, CQ-05, CQ-06A. **Requires** The deployed demo, two LINE test accounts, and a staff device.

Record the walkthrough and results against the [demo acceptance checks](REQUIREMENT.md#how-to-tell-the-demo-works).

- [ ] Scan the QR, add the Official Account, and use **รับคิว** on a 375 px phone in LINE. Reopen the same number before and after activation. Sign in as staff, select the dated ticket from today's waiting queue, activate after payment, prepare, mark Ready twice, then confirm handover. Verify that only the ticket owner receives one Thai message with the matching number on their test phone and that handover removes the row from the active queue.
- [ ] With the test adapter and controlled clock, verify Ready without a received message, timeout and retry recovery, one open pickup per account, daily reset, expiration, and an activated pickup spanning midnight.
- [ ] Check phone landscape, portrait tablet, and desktop at 200% zoom. Confirm Thai text wraps, focus stays visible, and status changes are announced once.
