-- Characters sent to AI models per day, per scope: one user, one network, or everyone.
CREATE TABLE IF NOT EXISTS quota_usage (
  scope TEXT NOT NULL,
  usage_day TEXT NOT NULL,
  units INTEGER NOT NULL,
  PRIMARY KEY (scope, usage_day)
);
