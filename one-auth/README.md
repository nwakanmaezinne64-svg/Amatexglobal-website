# AMATEXGLOBAL ONE Google authentication and marketplace Worker

This dedicated Cloudflare Worker serves AMATEXGLOBAL ONE authentication and the first marketplace release. It remains separate from the ZENVORA/iTUBE Live and AI services.

## Routes
- GET /api/auth/config — readiness only; no secrets returned.
- GET /api/auth/google/start — starts Google OAuth authorization-code flow.
- GET /api/auth/google/callback — validates OAuth state and Google identity, then creates a protected session.
- GET /api/auth/me — returns the signed-in member's basic profile.
- POST /api/auth/logout — revokes the current session.
- GET /api/market/listings — public active product listings.
- POST /api/market/listings — authenticated seller publishes a listing.
- GET /api/market/orders — authenticated buyer/seller views their orders and delivery events.
- POST /api/market/orders — authenticated buyer creates an unpaid order request.
- PATCH /api/market/orders/:id — seller updates order/delivery status; buyer may cancel a request before acceptance.

## Required Cloudflare setup (not performed by this repository)
1. Confirm the D1 database `amatexglobal-one-auth` exists and its ID in `wrangler.toml` is correct.
2. Apply the migrations from this Worker directory: `wrangler d1 migrations apply amatexglobal-one-auth --remote`. This applies both `0001_auth.sql` and `0002_market.sql`.
3. Confirm all four routes declared in `wrangler.toml` are attached to this Worker: `/api/auth/*`, `/api/market/*`, `/api/staff/roles`, and `/api/dropship/*`. Do not remove the existing dropshipping route.
4. Deploy the Worker from the `one-auth` directory.
5. Set Worker secrets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`; keep `APP_ORIGIN=https://amatexglobal.com`.
6. In the Google Cloud OAuth Web client, add origin `https://amatexglobal.com` and exact redirect URI `https://amatexglobal.com/api/auth/google/callback`.
7. Configure the OAuth consent screen and verify the app as required by Google's current policies.
8. Test sign-in, listing creation, stock handling, order permissions and delivery updates in a preview environment before enabling production traffic.

## Security notes
- OAuth state is random, one-use, stored hashed in D1, bound to an HttpOnly SameSite=Lax cookie and expires after 10 minutes.
- Google identity is validated server-side for issuer, audience, expiry, nonce and verified email.
- Session IDs are random, only hashes are stored in D1, and browser cookies are Secure, HttpOnly and SameSite=Lax.
- Seller actions and order updates require the signed-in session; buyers can see only their own orders and sellers can update only their own orders.
- Apply Cloudflare rate limits, monitor authentication errors, and add account recovery, session cleanup, staff MFA, privacy/export/deletion procedures and security review before broad production use.

## Marketplace release limitations
- The first release supports text listings, optional HTTPS image URLs, stock quantity, unpaid order requests and seller-entered carrier/tracking references with status history.
- It does NOT process payments, issue refunds, verify sellers/products, upload image files or query courier networks.
- Image URL listings are supported initially; secure direct uploads require a configured storage service.
- Keep all payments disabled until a provider is approved and integrated with proper account-holder oversight.

## Status
GitHub source code and migrations are prepared. This repository change does not create Cloudflare resources, apply D1 migrations, set secrets, configure routes or deploy the Worker by itself.
