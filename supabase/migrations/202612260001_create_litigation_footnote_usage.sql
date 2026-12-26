CREATE TABLE IF NOT EXISTS courtai.litigation_footnote_usage (
  user_id INTEGER NOT NULL REFERENCES courtai.users(id) ON DELETE CASCADE,
  footnote_id INTEGER NOT NULL REFERENCES courtai.litigation_footnote_library(id) ON DELETE CASCADE,
  use_count INTEGER NOT NULL DEFAULT 0,
  last_used_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, footnote_id)
);

CREATE INDEX IF NOT EXISTS litigation_footnote_usage_user_recent_idx
  ON courtai.litigation_footnote_usage (user_id, last_used_at DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS litigation_footnote_usage_user_popular_idx
  ON courtai.litigation_footnote_usage (user_id, use_count DESC, last_used_at DESC NULLS LAST);

INSERT INTO courtai.litigation_footnote_usage (user_id, footnote_id, use_count, last_used_at)
SELECT user_id, id, use_count, last_used_at
FROM courtai.litigation_footnote_library
WHERE scope = 'personal' AND (use_count > 0 OR last_used_at IS NOT NULL)
ON CONFLICT (user_id, footnote_id) DO NOTHING;
