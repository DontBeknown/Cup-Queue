# CupQueue architecture

CupQueue is one Next.js and TypeScript app on Vercel with Neon PostgreSQL. The café handles ordering, payment, and handover at the counter. Customers open the Thai ticket page through the LINE Official Account and LIFF. Staff use the Thai dashboard with one shared café sign-in. The LINE Login and Messaging API channels share a provider so the verified customer identity can receive a push message.

Use [REQUIREMENT.md](REQUIREMENT.md) for product behavior, [CONTEXT.md](CONTEXT.md) for pickup terminology, [UI_DESIGN.md](UI_DESIGN.md) for Thai copy and screen behavior, and [IMPLEMENTATION.md](IMPLEMENTATION.md) for ticket order and acceptance checks.

## Technology choices

| Area | Technology | Why we use it |
| --- | --- | --- |
| Web app and API | Next.js App Router, React, and TypeScript on Node.js 24 | Keeps the customer ticket, staff dashboard, and API in one application. TypeScript checks data types across modules, and the server checks permissions before returning protected data. |
| Database | Neon PostgreSQL for the demo, with `pg` for connections and `node-pg-migrate` for schema changes | Enforces unique daily pickup numbers, handles concurrent claims, and saves the Ready status and its notification together. |
| Customer identity | LINE LIFF and LINE Login | Opens inside LINE and verifies the customer's account on the server before accessing a ticket or choosing a message recipient. |
| Staff sign-in | Shared café credentials and PostgreSQL sessions | Supports the shared staff screen, lets the server revoke a session on sign-out, and applies one sign-in attempt limit across app instances. |
| Hosting | Vercel | Provides a stable HTTPS URL for staff and LIFF and keeps connection settings and credentials in the server environment. |
| Ready notifications | LINE Messaging API | Sends the pickup message in the café chat to the LINE account that claimed the ticket. LINE is the notification channel for the first release. |
| Development and testing | Docker Compose with PostgreSQL and LINE test adapters | Uses the same database engine as the demo and simulates message delivery outcomes without notifying real customers. |

The demo uses a Vercel project, a Neon database, and a LINE Official Account with LINE Login and Messaging API channels under the same provider. See the [demo setup guide](SETUP.md) for configuration and the [backend schema](BACKEND_SCHEMA.md) for data access.

**Ask the owner** to confirm who administers Vercel, Neon, and LINE and which monthly budget and message quota the café approves for live use.

## Server modules

| Module | Interface and ownership |
| --- | --- |
| Authentication | Verifies a LIFF ID token or staff session and issues the corresponding server-only principal. Creates and ends staff sessions. |
| Pickup domain | Pure pickup rules for expiration and valid transitions. Uses an explicit café date supplied by the queue module. |
| Pickup queue | Owns customer and staff operations, their authorization requirements, Bangkok dates, database transactions, notification orchestration, and the views returned to callers. |
| PostgreSQL | Owns database connections, SQL, and row mapping. Queue persistence is internal to the queue module's implementation. |
| LINE push | Satisfies the queue module's internal push seam. The production adapter sends the saved recipient, message, and retry key. A test adapter can return acceptance, prior acceptance, transient failure, unknown outcome, or permanent failure. |

App Router handlers verify credentials, validate HTTP input, invoke the queue module with the verified principal, and translate its result into a response. Server-rendered pages use the same authentication and queue modules directly when they need server-side data. The LIFF client and interactive dashboard call the HTTP routes. Database handles, transactions, delivery leases, LINE credentials, and raw provider responses stay on the server. [Next.js Route Handlers](https://nextjs.org/docs/app/getting-started/route-handlers)

### Class diagram

The boxes show logical modules and principal types. The handlers and queue operations can be implemented as TypeScript functions.

```mermaid
classDiagram
    direction LR
    class CustomerRoutes {
        +claimOrReopen(request)
        +getTicket(request, pickupId)
    }
    class StaffRoutes {
        +manageSession(request)
        +readPickups(request)
        +applyAction(request, pickupId)
        +retryNotification(request, pickupId)
    }
    class Authentication {
        +verifyCustomer(idToken) CustomerPrincipal
        +verifyStaff(sessionToken) StaffPrincipal
        +createStaffSession(credentials)
        +endStaffSession(sessionToken)
    }
    class CustomerPrincipal
    class StaffPrincipal
    class PickupQueue {
        +claimOrReopen(customer)
        +getOwnedTicket(customer, pickupId)
        +listActivePickups(staff)
        +findPickups(staff, pickupNumber)
        +getPickup(staff, pickupId)
        +applyPickupAction(staff, pickupId, action)
        +retryReadyNotification(staff, pickupId)
    }
    class PickupDomain {
        +evaluateExpiration(pickup, cafeDate)
        +evaluateAction(pickup, action, cafeDate)
    }
    class PostgreSQLPersistence
    class LinePush {
        <<interface>>
        +push(recipient, message, retryKey)
    }
    class LinePushAdapter

    CustomerRoutes ..> Authentication
    CustomerRoutes ..> PickupQueue
    StaffRoutes ..> Authentication
    StaffRoutes ..> PickupQueue
    Authentication ..> CustomerPrincipal : issues
    Authentication ..> StaffPrincipal : issues
    Authentication ..> PostgreSQLPersistence : staff sessions
    PickupQueue ..> CustomerPrincipal : requires for customer operations
    PickupQueue ..> StaffPrincipal : requires for staff operations
    PickupQueue ..> PickupDomain
    PickupQueue ..> PostgreSQLPersistence
    PickupQueue ..> LinePush
    LinePushAdapter ..|> LinePush
```

### Queue interface

Each operation takes an opaque, request-scoped principal from the authentication module. Staff operations require a verified staff principal even when called directly from a page. Customer operations always scope queries to the principal's LINE user ID. A claimed identity, pickup ID, and shared display number are insufficient credentials on their own.

| Caller | Operation | Result |
| --- | --- | --- |
| Customer | `claimOrReopen(customer)` | Existing open ticket or a newly issued ticket, with a creation flag. |
| Customer | `getOwnedTicket(customer, pickupId)` | Current ticket, including a closed ticket, or `not_found`. |
| Staff | `listActivePickups(staff)` | Active rows ordered by `activatedAt`, then `pickupId`, ascending. |
| Staff | `findPickups(staff, pickupNumber)` | Matching rows from today and yesterday in Asia/Bangkok, plus older active rows. Sort by `issueDate` descending. Apply expiration before returning matching waiting rows. |
| Staff | `getPickup(staff, pickupId)` | Current staff row, including a closed ticket, or `not_found`. |
| Staff | `applyPickupAction(staff, pickupId, action)` | Current staff row with `applied` or `already_applied`, or `not_found` or `transition_conflict`. A conflict includes the current staff row. |
| Staff | `retryReadyNotification(staff, pickupId)` | Current staff row after an attempt, or a row with the reason retry is unavailable. Missing pickups return `not_found`. |

A customer ticket has `pickupId` (UUID), `issueDate` (Gregorian `YYYY-MM-DD` in Asia/Bangkok), `pickupNumber` (positive integer), and `status` (stored status value). A staff row (`StaffPickup`) adds `activatedAt` (UTC ISO 8601 timestamp or `null`), `nextAction` (one of the actions below or `null`), and `notification` (`null` or an object with `state` and `canRetry`). Compute eligibility on the server for every view and recheck it in write operations. Format numbers with at least three digits and dates using the Thai UI conventions. Keep LINE user IDs, notification payloads, retry keys, attempt counts, and leases out of both views.

## PostgreSQL model

```mermaid
erDiagram
    daily_pickup_counter ||--o{ pickup_number : allocates
    pickup_number ||--o| ready_notification : has

    daily_pickup_counter {
        date issue_date PK
        integer last_number
    }
    pickup_number {
        uuid id PK
        date issue_date FK "Unique with number"
        integer number
        text line_user_id
        text status
        timestamptz issued_at
        timestamptz activated_at "Nullable"
    }
    ready_notification {
        uuid pickup_id PK, FK
        text recipient_line_user_id
        text message
        uuid retry_key UK
        text status
        timestamptz created_at
        timestamptz first_attempt_at "Nullable"
        timestamptz send_lease_until "Nullable"
        integer attempt_count
        text last_failure_kind "Nullable"
    }
    staff_session {
        text token_hash PK
        timestamptz expires_at
    }
    staff_sign_in_limit {
        boolean singleton PK
        integer failed_attempts
        timestamptz window_ends_at
    }
```

| Table | Columns and constraints |
| --- | --- |
| `daily_pickup_counter` | `issue_date date PRIMARY KEY`, `last_number integer` greater than zero. |
| `pickup_number` | `id uuid PRIMARY KEY`, `issue_date date` referencing the daily counter, `number integer` greater than zero, `line_user_id text`, `status text`, `issued_at timestamptz`, nullable `activated_at timestamptz`. Unique on `(issue_date, number)`. |
| `ready_notification` | `pickup_id uuid PRIMARY KEY` referencing the pickup, `recipient_line_user_id text`, `message text`, `retry_key uuid UNIQUE`, `status text`, `created_at timestamptz`, nullable `first_attempt_at timestamptz`, nullable `send_lease_until timestamptz`, `attempt_count integer` defaulting to zero, and nullable `last_failure_kind text` for `temporary`, `unknown`, or `permanent`. |
| `staff_session` | `token_hash text PRIMARY KEY` and `expires_at timestamptz`. Delete the session on sign-out. |
| `staff_sign_in_limit` | `singleton boolean PRIMARY KEY` constrained to `true`, `failed_attempts integer` greater than or equal to zero, and `window_ends_at timestamptz`. One seeded row shares the limit across instances. |

All columns are required except those marked nullable. Use checks for valid stored statuses, nonnegative attempt counts, and the relationship between pickup status and activation time. Add a partial unique index on `pickup_number(line_user_id)` for `waiting_for_activation`, `new`, `preparing`, and `ready`. Map SQL names to TypeScript at the persistence seam.

## Claim, expiration, and staff actions

| Action | Current status | Saved status |
| --- | --- | --- |
| `activate` | `waiting_for_activation` on the issue date | `new`, with `activated_at` set |
| `start_preparing` | `new` | `preparing` |
| `mark_ready` | `preparing` | `ready`, with one notification saved in the same transaction |
| `confirm_pickup` | `ready` | `picked_up` |

- Serialize claims for the same LINE user with a transaction-scoped advisory lock. Get the current timestamp after taking the lock, derive the Bangkok date, expire the customer's stale waiting ticket, and return any remaining open ticket. When none exists, atomically insert or increment the daily counter with `INSERT ... ON CONFLICT ... DO UPDATE ... RETURNING` and insert the pickup in the same transaction. The first allocation for each date is 1.
- A waiting ticket expires at the next Bangkok midnight. Persist the change during claim, ticket read, staff lookup, or activation when applicable. Lock or conditionally update the waiting row and return its current state if a concurrent action wins. Activated tickets remain active across midnight.
- Serialize staff actions by pickup row and evaluate the transition against the locked state and the current server time. An action targeting the current status returns `already_applied` without repeating side effects. A stale or out-of-order action returns `transition_conflict` with the current row. A staff client can fetch that row by ID after a timeout, including after pickup removes it from the active list.

## Ready delivery and retry

1. The first `mark_ready` saves Ready and one `pending` notification in the same transaction. Save the recipient, the Thai message with the displayed pickup number, and a UUID retry key. After commit, the queue module awaits one bounded LINE attempt in the same HTTP request. Independent reads can see Ready immediately after commit.
2. Acquire the send lease in a short transaction. Lock the pickup first and the notification second. Check that the pickup is still `ready`, no lease is valid, and the notification is eligible. The initial attempt can claim only an unattempted pending row. A staff retry can claim a pending or retryable row, including an unsent row left by an interrupted request. Set `first_attempt_at` on the first lease claim and increment `attempt_count` on each claim. Commit before contacting LINE. A pickup confirmed before lease acquisition blocks the send. A pickup confirmed after acquisition can complete while that attempt finishes, and blocks further attempts.
3. Bound the request timeout below the lease duration. Send the stored payload and retry key on every attempt. Record `accepted` for acceptance or confirmed prior acceptance, `retryable` for temporary or unknown outcomes, and `failed` for permanent failures. Clear the lease and write the result only if the attempt count still matches. If a request stops before recording its result, the row becomes retryable by staff once the lease expires and eligibility is rechecked. Repeating `mark_ready` never starts a second attempt. [LINE retry behavior](https://developers.line.biz/en/docs/messaging-api/retrying-api-request/)
4. Limit attempts after the first lease claim to the following 24 hours, measured from `first_attempt_at`. Check the deadline at lease acquisition and immediately before starting the outgoing request. If the deadline passes between those checks, release only that attempt's lease and return `retry_window_closed`. Likewise, an attempt whose lease is already expired before it begins must yield to the current saved state. A row with no first attempt has no retry deadline yet. Expose the customer ticket status independently from LINE acceptance.

Stored notification statuses are `pending`, `retryable`, `accepted`, and `failed`. The staff view derives `notification.state` as `pending`, `sending`, `retryable`, `unknown`, `accepted`, `failed`, or `retry_window_closed`. A valid lease takes precedence over the retry window display. An expired lease with an unrecorded attempt shows `unknown` while within the window. A temporary failure shows `retryable`, while an ambiguous outcome shows `unknown`. Set `canRetry` only when the pickup is Ready, the send is eligible, and there is no valid lease. The UI uses the [Thai copy and retry behavior](UI_DESIGN.md#staff-dashboard).

## HTTP routes

Define each path under `src/app/api/` using `route.ts` and a `[pickupId]` segment where shown. Send JSON in request bodies that specify fields and omit the body elsewhere. Protected responses and credential responses use `Cache-Control: no-store`.

| Method and path | Authentication | Request | Success |
| --- | --- | --- | --- |
| `POST /api/customer/pickups` | LIFF bearer ID token | No body. Open the ticket from LINE or explicitly request a new one. | `201 { ticket }` on creation with `Location: /api/customer/pickups/{pickupId}`, or `200 { ticket }` when reopened. |
| `GET /api/customer/pickups/{pickupId}` | LIFF bearer ID token | UUID path parameter. | `200 { ticket }` with current status. Refreshing this route never allocates a pickup. |
| `POST /api/staff/session` | Shared café credentials | `{ username, password }` as nonempty strings with bounded lengths. | `204` with the staff session cookie. |
| `DELETE /api/staff/session` | Staff session cookie if present | No body. | `204` with the cookie cleared, including for an absent or expired session. |
| `GET /api/staff/pickups` | Staff session cookie | Optional single `number` query parameter. Without it, list today's waiting tickets by number, followed by all active pickups in activation order. | `200 { pickups: StaffPickup[] }`. An empty list is a successful response. |
| `GET /api/staff/pickups/{pickupId}` | Staff session cookie | UUID path parameter. | `200 { pickup }` for the current staff row. |
| `PATCH /api/staff/pickups/{pickupId}` | Staff session cookie | UUID path parameter and `{ action }` from the action table. | `200 { pickup, outcome }` where `outcome` is `applied` or `already_applied`. A saved Ready transition stays successful when the LINE attempt fails. |
| `POST /api/staff/pickups/{pickupId}/ready-notification/retry` | Staff session cookie | UUID path parameter, no body. | `200 { pickup }` after a retry attempt, including delivery failures, or when the notification was already accepted. |

For the optional number lookup, trim surrounding whitespace and accept ASCII digits with optional leading zeros and one optional leading `#`. The normalized integer must be from 1 to 2147483647. A literal `#` in the query value must be URL-encoded, for example `?number=%23024`. Return dated results so staff can select the intended pickup ID.

### Credentials

Initialize LIFF with the `openid` scope. Use the raw ID token as `Authorization: Bearer <token>` on customer requests over HTTPS. Verify it server-side with the configured LINE Login channel and validate the verification response before using its subject. Treat expired or invalid credentials as `401` and temporary verification unavailability as `503`. Keep credentials out of URLs and logs. [LINE ID token verification](https://developers.line.biz/en/docs/line-login/verify-id-token/) · [LIFF reference](https://developers.line.biz/en/reference/liff/)

Verify the shared login against server-side configuration and rate-limit login attempts across app instances. On sign-in generate a fresh random session token, store only its hash with an eight-hour expiration in PostgreSQL, and replace any existing session presented by that browser. Use a host-only `cupqueue_staff_session` cookie with `HttpOnly`, `Secure` on HTTPS, `SameSite=Lax`, `Path=/`, and a matching lifetime. Verify the session and expiry on every protected staff request. Require the request's `Origin` to match the configured app origin for staff sign-in, sign-out, and other staff writes. [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) · [OWASP CSRF prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)

### Errors and recovery

Application errors use `{ error: { code } }`, with `pickup` alongside `error` on staff conflicts. Codes are stable identifiers. The screens render Thai copy using the UI design.

| Status | Code and behavior |
| --- | --- |
| `400` | `invalid_request` for malformed JSON, invalid UUID, action, or query. |
| `401` | `unauthenticated` for missing, invalid, or expired protected credentials. `invalid_credentials` for a rejected shared sign-in. |
| `403` | `origin_not_allowed` for a staff write with a missing or mismatched origin. |
| `404` | `pickup_not_found` for an absent pickup or a customer requesting someone else's pickup. |
| `409` | `transition_conflict` for stale or out-of-order staff actions. Retry conflicts use `pickup_not_ready`, `notification_unavailable`, `notification_in_flight`, `notification_failed`, or `retry_window_closed`. Include the current staff row so the UI can update available actions. For retries, check the pickup status first. If it is Ready, return the current row for an accepted send and use `notification_unavailable` for a missing notification. |
| `415` | `unsupported_media_type` when a route that expects JSON receives a different content type. |
| `429` | `rate_limited` when sign-in exceeds the configured limit. |
| `503` | `temporarily_unavailable` for a known temporary database or identity verification outage. |
| `500` | `internal_error` for an unexpected server failure. |

On staff session expiry, clear protected data from the screen and return to sign-in. After an uncertain staff mutation, read the saved row by ID before enabling another action. Refresh the visible customer ticket by ID and refresh the staff open queue without disturbing an unchanged row’s focus.

## Sequence diagrams

### Customer claims or reopens a ticket

```mermaid
sequenceDiagram
    actor Customer
    participant LIFF as LIFF page
    participant Route as Customer route
    participant Auth as Authentication
    participant LINE as LINE Login
    participant Queue as Pickup queue
    participant DB as PostgreSQL

    Customer->>LIFF: Open ticket or request a new number
    LIFF->>Route: POST /api/customer/pickups with ID token
    Route->>Auth: Verify customer token
    Auth->>LINE: Verify token for configured channel
    LINE-->>Auth: Verified subject
    Auth-->>Route: Customer principal
    Route->>Queue: claimOrReopen(customer)
    Queue->>DB: Begin transaction and lock claims for this customer
    Queue->>DB: Expire stale waiting pickup and look for an open pickup
    alt Open pickup exists
        DB-->>Queue: Existing ticket data
    else No open pickup
        Queue->>DB: Increment Bangkok date counter and insert pickup
        DB-->>Queue: New ticket data
    end
    Queue->>DB: Commit
    Queue-->>Route: Ticket and creation flag
    Route-->>LIFF: 200 existing ticket or 201 new ticket
    LIFF->>Route: GET /api/customer/pickups/{pickupId} for status refresh
    Route->>Auth: Verify customer token
    Auth-->>Route: Customer principal
    Route->>Queue: getOwnedTicket(customer, pickupId)
    Queue->>DB: Read owned pickup and apply expiration if due
    Queue-->>Route: Current ticket or not found
    Route-->>LIFF: 200 ticket or 404
```

### Staff signs in, finds a pickup, and activates it

```mermaid
sequenceDiagram
    actor Staff
    participant UI as Staff dashboard
    participant Route as Staff routes
    participant Auth as Authentication
    participant Queue as Pickup queue
    participant DB as PostgreSQL

    Staff->>UI: Enter café credentials
    UI->>Route: POST /api/staff/session
    Route->>Route: Check origin and validate request
    Route->>Auth: Verify credentials and create session
    Auth->>DB: Store session token hash and expiry
    Auth-->>Route: Session token
    Route-->>UI: 204 with staff session cookie
    Staff->>UI: Open or refresh the pickup queue
    UI->>Route: GET /api/staff/pickups
    Route->>Auth: Verify staff session
    Auth-->>Route: Staff principal
    Route->>Queue: listOpenPickups(staff)
    Queue->>DB: Read today's waiting tickets and all active pickups
    Queue-->>Route: Open rows and available actions
    Route-->>UI: 200 with open pickups
    Staff->>UI: Select the dated ticket and confirm payment
    UI->>Route: PATCH /api/staff/pickups/{pickupId} with activate
    Route->>Route: Check origin and validate request
    Route->>Auth: Verify staff session
    Auth-->>Route: Staff principal
    Route->>Queue: applyPickupAction(staff, pickupId, activate)
    Queue->>DB: Lock pickup and check status and Bangkok issue date
    alt Pickup is eligible
        Queue->>DB: Save New and activation time, then commit
        Queue-->>Route: Updated row and applied outcome
        Route-->>UI: 200 with updated pickup
    else Pickup is already New
        Queue-->>Route: Current row and already applied outcome
        Route-->>UI: 200 with current pickup
    else Pickup exists but activation is out of order or expired
        Queue-->>Route: Transition conflict with current row
        Route-->>UI: 409 with current pickup
    end
```

### Ready transition, LINE attempt, and staff retry

```mermaid
sequenceDiagram
    actor Staff
    participant Route as Staff routes
    participant Auth as Authentication
    participant Queue as Pickup queue
    participant DB as PostgreSQL
    participant LINE as LINE push adapter

    Staff->>Route: PATCH /api/staff/pickups/{pickupId} with mark_ready
    Route->>Route: Check origin and validate request
    Route->>Auth: Verify staff session
    Auth-->>Route: Staff principal
    Route->>Queue: applyPickupAction(staff, pickupId, mark_ready)
    Queue->>DB: Save Ready and pending notification in one transaction
    DB-->>Queue: Commit
    Note over Queue,DB: Customer reads can now see Ready
    Queue->>DB: Lock pickup then notification and claim initial lease if eligible
    alt Lease acquired and usable
        DB-->>Queue: Committed lease and saved payload
        Queue->>LINE: Push with saved retry key and bounded timeout
        LINE-->>Queue: Acceptance, failure, or unknown outcome
        Queue->>DB: Save outcome and clear lease if attempt count matches
    else Lease unavailable
        DB-->>Queue: Current notification state
    end
    Queue-->>Route: Current row and applied outcome
    Route-->>Staff: 200 with saved pickup and notification state

    opt Staff requests a retry
        Staff->>Route: POST /api/staff/pickups/{pickupId}/ready-notification/retry
        Route->>Route: Check origin and validate request
        Route->>Auth: Verify staff session
        Auth-->>Route: Staff principal
        Route->>Queue: retryReadyNotification(staff, pickupId)
        Queue->>DB: Lock pickup then notification and check Ready, lease, and deadline
        alt Retry lease acquired and usable
            DB-->>Queue: Committed lease and same saved payload
            Queue->>LINE: Push with the same recipient, message, and retry key
            LINE-->>Queue: Push outcome, including any prior acceptance
            Queue->>DB: Save outcome and clear lease if attempt count matches
            Queue-->>Route: Current pickup
            Route-->>Staff: 200 with current pickup
        else Notification already accepted and pickup still Ready
            Queue-->>Route: Current pickup
            Route-->>Staff: 200 with current pickup
        else Existing pickup is ineligible for retry
            Queue-->>Route: Retry conflict with current pickup
            Route-->>Staff: 409 with reason and current pickup
        end
    end
```

## Verification

- Exercise the public queue interface with PostgreSQL and a controlled clock. Cover concurrent claims for the same and different customers, Bangkok midnight, a stale activation, duplicate or out-of-order actions, lookup across dates, and a Ready transition that commits with exactly one notification.
- Use the LINE test adapter to hold an attempt open, simulate a timeout after acceptance, return confirmed prior acceptance, and simulate an interrupted attempt with an expired lease. Verify concurrent retries, pickup racing with lease acquisition, an older attempt result arriving late, the 24-hour cutoff, and Ready visibility during a failed send.
- Check the HTTP routes and direct server calls for authorization, cross-customer isolation, signed-out staff access, origin enforcement, request validation, and conflict recovery. Follow the ticket checks in [IMPLEMENTATION.md](IMPLEMENTATION.md), including a real message on the LINE test phone.
