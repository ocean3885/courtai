-- Each revision is immutable. The app initializes revision 1 from the V3
-- calculator's original schedules when the catalog is first requested.
CREATE TABLE IF NOT EXISTS courtai.auction_standard_revisions (
  revision integer PRIMARY KEY CHECK (revision > 0),
  entries jsonb NOT NULL CHECK (jsonb_typeof(entries) = 'array'),
  delta jsonb NOT NULL,
  reason text NOT NULL,
  actor_id integer,
  actor_name text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE courtai.auction_standard_revisions ENABLE ROW LEVEL SECURITY;
