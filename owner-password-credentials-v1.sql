CREATE TABLE IF NOT EXISTS owner_password_credentials (
  email TEXT PRIMARY KEY NOT NULL,
  salt TEXT NOT NULL,
  verifier TEXT NOT NULL
);
