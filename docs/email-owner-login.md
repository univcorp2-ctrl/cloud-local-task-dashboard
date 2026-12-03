# Owner email/password login

Open the private property dashboard and sign in with the configured owner email.
The login button submits a browser form and works with JavaScript disabled.
An unsuccessful attempt returns to the login screen with an error message.
For first-time registration, select 新規登録 on the login page, enter the owner
email and a new password, then enter the eight-digit code delivered by email.
Registration opens the original dashboard view.

- Email confirmation codes expire after ten minutes. Five failed attempts invalidate that code, and the owner can request a new code after two minutes. The mailer is an internal Worker with a fixed recipient, using the existing Cloudflare Email Routing domain.
- Previously issued invitations are single-use and expire. The URL fragment contains the random
  token, and D1 stores only its SHA-256 digest.
- A D1 batch writes the salted, server-peppered password verifier and consumes
  the code or invitation in one transaction. A failed write leaves the proof usable.
- Registration, login and session validation read the credential from D1.
  Credentials previously registered in KV remain usable until replaced in D1.
  The separately configured encrypted Pages password remains supported.
- New sessions use a signed Secure, HttpOnly cookie with a maximum of 365 days.
  Browser storage controls can shorten retention. Changing the registered
  password invalidates sessions issued against its previous verifier.
  Existing bearer tokens, pairing and scoped agent/MCP authorization are separate.
- Production limits password attempts per IP fingerprint with atomic D1 updates.
  Apply `owner-password-login-attempts-v1.sql` before deploying the login handler.

Apply `owner-password-credentials-v1.sql` to the `HIRO_DATA` D1 database before
deploying the registration code. Apply `owner-registration-invites-v1.sql` and
`owner-registration-codes-v1.sql` as well. Deploy the internal mailer from
`scripts/owner-registration-mailer/wrangler.toml` and configure its `OWNER_EMAIL`
secret to match the Pages owner email. Verify code delivery, register with a test
account in an isolated environment, check immediate access, sign out and back in,
and confirm anonymous requests cannot access inventory.
