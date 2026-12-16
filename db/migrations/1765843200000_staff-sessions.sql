-- Up Migration

CREATE TABLE staff_session (
  token_hash text PRIMARY KEY,
  expires_at timestamptz NOT NULL
);

CREATE INDEX staff_session_expires_at_idx ON staff_session (expires_at);

CREATE TABLE staff_sign_in_limit (
  singleton boolean PRIMARY KEY CHECK (singleton),
  failed_attempts integer NOT NULL CHECK (failed_attempts >= 0),
  window_ends_at timestamptz NOT NULL
);

INSERT INTO staff_sign_in_limit (singleton, failed_attempts, window_ends_at)
VALUES (true, 0, '-infinity');

-- Down Migration

DROP TABLE staff_sign_in_limit;
DROP TABLE staff_session;
