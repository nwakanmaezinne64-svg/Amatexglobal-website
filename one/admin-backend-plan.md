# AMATEXGLOBAL ONE — authentication and admin backend plan

## Scope
Build a dedicated Cloudflare Worker API and D1 database for AMATEXGLOBAL ONE. Keep it separate from the existing iTUBE/Live and AI Workers. The static website is hosted by Cloudflare Pages; this plan does not itself create or bind a Worker, D1 database, secrets, OAuth applications, or email delivery.

## Core data model
- `users`: opaque user ID, normalized email, verification timestamp, display name, account status, created/updated timestamps.
- `credentials`: user ID, password hash, password-updated timestamp; never store plaintext passwords.
- `oauth_identities`: user ID, provider name, provider subject; unique provider/subject pair.
- `sessions`: hashed opaque session token, user ID, expiry, revocation timestamp, created timestamp.
- `admin_roles`: user ID, role, granted-by, granted-at, revoked-at. No public self-registration of admin roles.
- `reports`: reporter, target type/ID, reason, evidence reference, status, assigned reviewer, timestamps.
- `moderation_actions`: report/target reference, action, reason, actor, appeal state, timestamp.
- `audit_events`: actor, action, target, request ID, timestamp, minimal safe metadata. Append-only from application code.
- `platform_settings`: allowlisted setting key/value, updater and timestamp. Never store secrets here.

## Authentication requirements
1. Use a maintained authentication library/provider where practical. If implementing credentials, use Argon2id (or a vetted equivalent), verification and reset tokens with short expiry, single-use token hashes, rate limiting and abuse monitoring.
2. Use OAuth/OIDC authorization-code flow with PKCE where supported; validate state, nonce, issuer, audience, signature and exact redirect URI.
3. Keep all client secrets and signing keys in Cloudflare Worker secrets, never in Git, D1, Pages assets or browser code.
4. Use HTTPS and opaque random sessions in Secure, HttpOnly, SameSite cookies. Store only a hash of the session token in D1; rotate on login/privilege changes; revoke on logout, password reset and account suspension. Add CSRF protections to state-changing requests.
5. Do not put passwords, access tokens or session tokens in localStorage/sessionStorage. Do not log credentials, tokens or unnecessary personal data.
6. Provide account deletion, data export/support processes and a clear privacy/retention policy before production.

## Admin authorization model
- All admin APIs must authenticate the session and check the current role on the server for every request.
- Suggested least-privilege roles: `owner_admin`, `support_agent`, `moderator`, `content_manager`, and read-only `analyst`.
- Grant the initial owner role only through a controlled deployment/bootstrap process after verifying the account out of band. Never grant admin based only on a submitted email address or a browser flag.
- Require MFA for all staff accounts; use step-up authentication for role changes, account suspension, and other sensitive actions.
- Record every privileged read/write that materially affects accounts or content in audit events. Do not expose private messages or credentials in the dashboard by default.
- Use a two-person approval for highly sensitive operations such as granting owner-level roles or changing security configuration.
- Include reason codes, reviewer notes, appeal handling and retention limits for moderation decisions.
- Protect APIs with strict input validation, parameterized SQL, origin/CSRF controls, rate limits, pagination and safe error messages.

## Initial API outline
- `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`
- `POST /auth/verify-email`, `POST /auth/password-reset/request`, `POST /auth/password-reset/confirm`
- `GET /account/me`
- `GET /admin/overview`
- `GET /admin/users`, `GET /admin/reports`, `POST /admin/reports/:id/decision`
- `GET /admin/content/review`, `GET/PUT /admin/settings`
- `GET /admin/audit`
Every `/admin/*` route must enforce server-side role checks and audit appropriate access.

## Social providers
- Google OIDC; YouTube users use their Google account.
- Sign in with Apple with Apple developer setup and domain verification.
- Meta/Facebook Login subject to Meta app setup and policy review.
- Instagram is an account connection only for supported professional/business use cases and approved API permissions; it is not a universal login provider.

## Preview status
`one/admin/index.html` is a static design preview with no real account data and no working administrative actions. It is not access-controlled and must not be treated as a live admin console. Do not enter credentials or personal data. The authentication buttons in the member app remain disabled until the backend and provider configuration have been implemented and tested.

## Deployment checklist
- Create a dedicated Worker and D1 database for AMATEXGLOBAL ONE.
- Add secrets only through the Cloudflare dashboard/secret interface.
- Configure email delivery and verified sender domain.
- Configure each OAuth provider and exact callback URLs.
- Apply and review D1 migrations; add backups and retention/deletion procedures.
- Test security, recovery, authorization boundaries, audit logging and mobile flows.
- Deploy to a preview environment first; publish only after explicit approval and successful tests.

## Language and localization plan
- English (`en`) is the default language and fallback when a translation is unavailable.
- Provide a language selector in the member app. Initial Nigerian rollout priorities: Igbo (`ig`), Yorùbá (`yo`), Hausa (`ha`), Nigerian Pidgin (use a documented product locale tag), Fulfulde, Kanuri, Tiv, Edo/Bini, Ibibio, Efik, Nupe, Gbagyi, Idoma, Igala, Urhobo, Itsekiri, Ijaw and additional languages based on community demand and qualified translator availability.
- International rollout should be extensible rather than claiming an exhaustive list: Arabic, French, Spanish, Portuguese, Swahili, German, Chinese, Hindi, Urdu, Italian, Dutch, Russian, Japanese, Korean, Turkish, Persian, Bengali, Indonesian, Malay, Thai, Vietnamese, Polish, Ukrainian, Greek, Hebrew, Swedish, Norwegian, Danish, Finnish and additional locale packs.
- Use BCP 47 locale identifiers where available, Unicode-safe storage, translation keys rather than duplicated page markup, locale-aware dates/numbers, and language preference on the user profile once accounts exist.
- Implement right-to-left layout direction for Arabic, Persian and Hebrew; test mixed-direction text, forms, navigation and accessibility.
- Do not rely on unreviewed machine translation for legal, privacy, safety, payment, moderation or account-recovery messages. Have fluent speakers review each pack and publish translation completeness/version metadata.
- The language selector currently demonstrates selection only. It does not translate page content yet. Roll out complete language packs in tested stages; English remains visible for untranslated strings.
