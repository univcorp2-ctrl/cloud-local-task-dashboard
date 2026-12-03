# Owner email/password login

Open the private property dashboard and sign in with the configured owner email.
For first-time registration, open a current administrator-issued invitation.
The verified invitation fills the owner email, and the owner sets their own
password. After registration, the same browser opens the original dashboard view.

- Invitations are single-use and expire. The URL fragment contains the random
  token, and D1 stores only its SHA-256 digest.
- A D1 batch writes the salted, server-peppered password verifier and consumes
  the invitation in one transaction. A failed write leaves the invite usable.
- Registration, login and session validation read the credential from D1.
  Credentials previously registered in KV remain usable until replaced in D1.
  The separately configured encrypted Pages password remains supported.
- Sessions use a signed Secure, HttpOnly cookie. Changing the registered
  password invalidates sessions issued against its previous verifier.
  Existing bearer tokens, pairing and scoped agent/MCP authorization are separate.

Apply `owner-password-credentials-v1.sql` to the `HIRO_DATA` D1 database before
deploying the registration code. The existing `owner-registration-invites-v1.sql`
schema is also required. Verify the invite, register with a test account in an
isolated environment, check access immediately and after signing out and back in,
and check that anonymous requests still cannot access inventory.
