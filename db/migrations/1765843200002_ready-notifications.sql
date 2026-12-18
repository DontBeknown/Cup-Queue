-- Up Migration

CREATE TABLE ready_notification (
  pickup_id uuid PRIMARY KEY REFERENCES pickup_number (id),
  recipient_line_user_id text NOT NULL,
  message text NOT NULL,
  retry_key uuid NOT NULL UNIQUE,
  status text NOT NULL CHECK (status IN ('pending', 'retryable', 'accepted', 'failed')),
  created_at timestamptz NOT NULL,
  first_attempt_at timestamptz,
  send_lease_until timestamptz,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_failure_kind text CHECK (last_failure_kind IN ('temporary', 'unknown', 'permanent')),
  CHECK ((attempt_count = 0) = (first_attempt_at IS NULL)),
  CHECK (send_lease_until IS NULL OR first_attempt_at IS NOT NULL)
);

CREATE INDEX pickup_number_active_order
  ON pickup_number (activated_at, id)
  WHERE status IN ('new', 'preparing', 'ready');

CREATE INDEX pickup_number_display_lookup ON pickup_number (number, issue_date DESC);

-- Down Migration

DROP INDEX pickup_number_display_lookup;
DROP INDEX pickup_number_active_order;
DROP TABLE ready_notification;
