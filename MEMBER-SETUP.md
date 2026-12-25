# AmatexGlobal member system — setup notes

This repository now contains the first server-side member-account endpoints as Cloudflare Pages Functions.

## What is included
- POST /api/register — create a regular member account.
- POST /api/login — sign in with email and password.
- GET /api/me — read the current signed-in member.
- POST /api/logout — end the current session.
- Passwords are hashed with PBKDF2-SHA-256; raw passwords are never stored.
- Session tokens are random, stored as SHA-256 hashes in D1, and delivered in Secure, HttpOnly, SameSite cookies.
- Public registration always assigns role `member`; it cannot create an administrator.

## Required Cloudflare setup before the endpoints can work
1. In Cloudflare Dashboard, open Workers & Pages → D1 SQL Database and create a NEW database named `amatexglobal-members`.
2. Open that new database's Console and execute the contents of `schema.sql`.
3. Open Workers & Pages → Pages → `amatexglobal-website` → Settings → Functions.
4. Add a D1 database binding with variable name `DB` and select `amatexglobal-members`.
5. Save the binding and trigger a new Pages deployment.

Do not bind the database used by iTUBE or any existing Worker. Use a dedicated database for this website.

## Test after binding
- GET https://amatexglobal-website.pages.dev/api/me should return 401 before sign-in (not a server error).
- Registration and login should be tested with a test account first.
- Use POST requests with JSON for /api/register and /api/login.

## Important launch requirements still outstanding
This is the API foundation, not a finished public account product. Before opening registration widely, add abuse/rate limiting and bot protection, email verification, password reset, account deletion/export, security monitoring, and frontend registration/login pages. Do not collect payment details or identity documents through these endpoints.
