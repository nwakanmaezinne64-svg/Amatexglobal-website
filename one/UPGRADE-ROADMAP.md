# AMATEXGLOBAL ONE — full upgrade delivery plan

## Phase 1: Experience and localization (this branch)
- Preserve the existing 11 destinations, mobile navigation, search, PWA entry point and preview disclosures.
- Improve the blue-and-white homepage styling, keyboard focus and mobile layout.
- Add initial homepage language packs for English, Igbo, Yorùbá, Hausa, Nigerian Pidgin, Arabic and French.
- Keep English as fallback. The initial packs translate the homepage essentials only; detailed service panels, legal text and account flows remain English until reviewed.
- Arabic uses right-to-left document direction. Full RTL review is still required before production localization.
- Have fluent speakers review every translation before describing it as approved or complete.

## Phase 2: Secure platform backend
The current preview does not become a working platform merely by adding front-end code. The following infrastructure must be created and tested in Cloudflare:
1. Dedicated AMATEXGLOBAL ONE Worker API and D1 database, separate from the existing iTUBE/Live and AI services.
2. Versioned D1 migrations for users, credentials, OAuth identities, sessions, profiles, listings, enquiries, moderation reports and append-only audit events.
3. Server-side authentication with verified email, secure password hashing, recovery, rate limits, CSRF protection and opaque Secure/HttpOnly/SameSite session cookies.
4. Google OIDC, Apple Sign-In and Meta/Facebook provider configuration with exact redirect URIs and server-side secret storage. Instagram remains an optional supported account connection, not a universal sign-in method.
5. Role-based admin authorization on every admin API request, MFA for staff, least-privilege roles and auditable sensitive actions.
6. Privacy, retention, export/deletion, abuse reporting, moderation, backup and incident-response procedures.

## Phase 3: Service integrations
- Country Market: listings, seller verification, buyer enquiries, stock confirmation and delivery status.
- ONE HUMAN and Jobs: profiles, portfolios, applications and safe contact workflows.
- ONE CONNECT and ONE CALL: secure messaging/calling provider, block/report controls and consent-first location sharing (off by default).
- ONE VIDEO and ONE MUSIC: authorized uploads, moderation, storage, playback and copyright complaint workflows.
- ONE AI: approved provider integration with clear usage limits and privacy disclosures.
- ONE ADS and ONE HELP: transparent campaign and community-support workflows.
- Any money movement, creator payouts or payments require eligible account-holder oversight, provider approval, legal review and security testing. Keep these features non-transactional previews until approved.

## Deployment and release gates
- Work on a feature branch; do not overwrite production directly.
- Review the pull request and run automated checks before merging.
- Deploy to a preview environment first; test mobile layout, keyboard accessibility, language fallback, RTL behavior and PWA loading.
- Do not enable sign-in buttons or claim any service is live until its backend and provider integration passes end-to-end tests.
- Production publishing requires the user's explicit approval after reviewing the pull request.
