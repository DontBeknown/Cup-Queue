-- Up Migration

CREATE TABLE daily_pickup_counter (
  issue_date date PRIMARY KEY,
  last_number integer NOT NULL CHECK (last_number > 0)
);

CREATE TABLE pickup_number (
  id uuid PRIMARY KEY,
  issue_date date NOT NULL REFERENCES daily_pickup_counter (issue_date),
  number integer NOT NULL CHECK (number > 0),
  line_user_id text NOT NULL,
  status text NOT NULL CHECK (status IN (
    'waiting_for_activation', 'new', 'preparing', 'ready', 'picked_up', 'expired'
  )),
  issued_at timestamptz NOT NULL,
  activated_at timestamptz,
  UNIQUE (issue_date, number),
  CHECK ((activated_at IS NULL) = (status IN ('waiting_for_activation', 'expired')))
);

CREATE UNIQUE INDEX pickup_number_one_open_per_customer
  ON pickup_number (line_user_id)
  WHERE status IN ('waiting_for_activation', 'new', 'preparing', 'ready');

-- Down Migration

DROP TABLE pickup_number;
DROP TABLE daily_pickup_counter;
