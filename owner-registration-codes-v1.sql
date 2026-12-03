CREATE TABLE IF NOT EXISTS owner_registration_codes (
  email TEXT PRIMARY KEY NOT NULL,
  challenge TEXT NOT NULL,
  digest TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL,
  resend_at INTEGER NOT NULL
);
