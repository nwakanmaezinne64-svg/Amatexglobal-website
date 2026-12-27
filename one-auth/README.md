# AMATEXGLOBAL ONE Google authentication Worker

This is a dedicated authentication service for AMATEXGLOBAL ONE. It is separate from the Wix, ZENVORA/iTUBE and AI projects.

## Routes
- GET /api/auth/config — readiness only; no secrets returned.
- GET /api/auth/google/start — starts Google OAuth authorization-code flow and forces account selection.
- GET /api/auth/google/callback — validates state, exchanges the code server-side, validates the Google ID token, creates/links the member account and sets a protected session cookie.
- GET /api/auth/me — returns the signed-in member's basic profile.
- POST /api/auth/logout — revokes the current session.

## Required Cloudflare setup (not performed by this repository)
1. Create a dedicated D1 database named `amatexglobal-one-auth`.
2. Replace the placeholder database ID in `wrangler.toml`; apply `migrations/0001_auth.sql`.
3. Configure the Worker route `amatexglobal.com/api/auth/*` and deploy the Worker.
4. Set Worker secret `GOOGLE_CLIENT_ID` (Google OAuth Web client ID) and secret `GOOGLE_CLIENT_SECRET`; set `APP_ORIGIN=https://amatexglobal.com`.
5. In the Google Cloud OAuth Web client, add Authorized JavaScript origin `https://amatexglobal.com` and exact Authorized redirect URI `https://amatexglobal.com/api/auth/google/callback`.
6. Configure the OAuth consent screen and publish/verify the app as required by Google's current policies.
7. Verify HTTPS, cookies, D1 migrations and callback behavior in a preview/staging environment before enabling production traffic.

## Security notes
- OAuth state is random, one-use, stored hashed in D1, bound to an HttpOnly SameSite=Lax cookie and expires after 10 minutes.
- Google identity token is validated server-side through Google's tokeninfo endpoint for issuer, audience, expiry, nonce and verified email.
- Session IDs are random, only hashes are stored in D1, and browser cookies are Secure, HttpOnly, SameSite=Lax.
- No Google access or refresh token is persisted because this app currently needs authentication only, not Google API access.
- No account is automatically granted administrator privileges. Admin authorization must be separately bootstrapped and checked server-side.
- Apply rate limits at Cloudflare, monitor authentication errors, and add account recovery, session rotation, cleanup jobs, MFA for staff, privacy/export/deletion procedures and security review before broad production use.
- The tokeninfo validation call is suitable for this first controlled integration; before high-volume production, validate Google JWT signatures locally using Google's published keys and add rate limiting/observability.

## Status
Source code and migration are implementation scaffolding. This does not create Cloudflare resources, set secrets, configure Google Cloud, or deploy anything by itself.
