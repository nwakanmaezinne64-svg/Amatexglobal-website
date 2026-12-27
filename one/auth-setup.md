# AMATEXGLOBAL ONE authentication setup

This document describes the work required before enabling real sign-in. The current `one/index.html` screen is a non-functional preview: its fields and provider buttons are intentionally disabled. It does not collect credentials, create accounts, or authenticate anyone.

## Supported sign-in plan

- **Email and password:** use a trusted authentication service or a server-side implementation with modern password hashing (Argon2id or an appropriately configured bcrypt implementation), email verification, password reset, rate limiting, and secure session cookies.
- **Google:** OAuth 2.0 / OpenID Connect. A Google account used for YouTube can use the same Google sign-in; a separate YouTube login button is unnecessary.
- **Apple:** Sign in with Apple, including the required Apple developer configuration and domain verification.
- **Facebook:** Meta Login, subject to Meta app configuration, review and permitted use.
- **Instagram:** offer an account connection after sign-in only for supported professional/business use cases and approved Meta API permissions. Do not present Instagram as a universal consumer identity provider.

## Required production safeguards

1. Keep provider client secrets and signing keys only in server-side secrets; never commit them or put them in browser JavaScript.
2. Use authorization-code flow with PKCE where supported, validate state and nonce, verify issuer/audience/signature, and use exact registered redirect URIs.
3. Use HTTPS, secure HttpOnly SameSite cookies, session rotation, CSRF protection, logout/revocation, rate limits and abuse monitoring.
4. Do not store plaintext passwords or authentication tokens in localStorage or sessionStorage.
5. Collect only the minimum account data needed. Publish clear privacy, retention, deletion and support information before launch.
6. Test registration, login, logout, password reset, email verification, account recovery, provider callback failures and mobile browser behavior before enabling buttons.

## Deployment status

No authentication provider is connected by this preview change. No backend, user database, account creation, password handling, social login, or live session has been implemented. Keep the provider controls disabled until a secure backend and provider configurations are ready and independently tested.

Do not share passwords, OAuth client secrets, API keys, recovery codes or session tokens in chat, issues, commits or screenshots.
