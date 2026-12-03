CREATE TABLE IF NOT EXISTS owner_password_login_attempts (
  fingerprint TEXT PRIMARY KEY NOT NULL,
  attempts INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_owner_login_attempt_expiry
  ON owner_password_login_attempts(expires_at);
CREATE TRIGGER IF NOT EXISTS prune_owner_login_attempts
AFTER INSERT ON owner_password_login_attempts
BEGIN
  DELETE FROM owner_password_login_attempts
  WHERE fingerprint IN (
    SELECT fingerprint FROM owner_password_login_attempts
    WHERE expires_at<=unixepoch() ORDER BY expires_at LIMIT 32
  );
END;
