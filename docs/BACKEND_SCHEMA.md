# CupQueue backend schema

CupQueue stores its queue, notification, and staff session data in PostgreSQL. See the [versioned migrations](../db/migrations), the [relationship diagram](ARCHITECHTURE.md#postgresql-model), and the [HTTP contract](ARCHITECHTURE.md#http-routes).

## Tables and fields

| Table | Fields | Purpose |
| --- | --- | --- |
| `daily_pickup_counter` | `issue_date`, `last_number` | Allocates display numbers per Bangkok calendar date. |
| `pickup_number` | `id`, `issue_date`, `number`, `line_user_id`, `status`, `issued_at`, `activated_at` | Stores each dated ticket, its owner, and the queue state. |
| `ready_notification` | `pickup_id`, `recipient_line_user_id`, `message`, `retry_key`, `status`, `created_at`, `first_attempt_at`, `send_lease_until`, `attempt_count`, `last_failure_kind` | Stores the message and coordinates delivery and retries. The row is saved in the same transaction as the Ready transition. |
| `staff_session` | `token_hash`, `expires_at` | Stores staff session hashes and expirations. The raw token is held in the session cookie. |
| `staff_sign_in_limit` | `singleton`, `failed_attempts`, `window_ends_at` | Applies the shared sign-in limit across app instances. |

The date and number are unique together. Each LINE account can have one open pickup, and each pickup can have one Ready notification. Every delivery attempt reuses the saved recipient, message, and retry key. Order details and payments stay at the café counter.

## Data access and permissions

| Role | Data and actions |
| --- | --- |
| Signed-out visitor | Can load public screens and submit staff credentials. |
| Verified LINE customer | Can claim or reopen their own ticket and read its ID, date, number, and status. |
| Signed-in staff | Can read authorized queue records, see the next action and notification summary, change a pickup's status, and retry eligible notifications. |
| Backend | Can use internal data for authentication, allocation, transitions, and message delivery. Raw LINE IDs, notification payloads, send leases, and retry keys are kept server-side. |
| LINE | Verifies customer identity and receives the saved recipient, message, and retry key when CupQueue sends a notification. |

Hosting, database, and LINE account administration are managed separately from the shared staff sign-in. **Ask the owner** how long to retain closed tickets and notification records and who handles deletion requests.
