# AMATEXGLOBAL Web Analytics Setup

## Current status
The main website (`/`) and AMATEXGLOBAL ONE app (`/one/`) now contain an optional Cloudflare Web Analytics loader. It remains inactive until a valid Cloudflare Web Analytics token is added. No visitor data is being reported by this code yet.

## Enable tracking
1. An authorized site administrator opens the Cloudflare dashboard.
2. Open **Analytics & Logs → Web Analytics** and add the site `amatexglobal.com`.
3. Copy the Web Analytics token provided for the domain.
4. In both `index.html` and `one/index.html`, replace the empty value in:
   `<meta name="cf-web-analytics-token" content="">`
   with that token.
5. Deploy the changes and visit both `https://amatexglobal.com/` and `https://amatexglobal.com/one/`.
6. Confirm that page views appear in Cloudflare Web Analytics. Allow for reporting delay.

## Privacy and scope
- The same domain token can be used on both paths when Cloudflare has configured Web Analytics for `amatexglobal.com`.
- Do not commit account passwords, API tokens, or unrelated Cloudflare secrets.
- Analytics should be disclosed in the site's privacy notice as appropriate.
- Do not treat a page view as a unique person, customer, order, or Nigerian visitor.
- Confirm country-level reporting in Cloudflare before making location-based claims.

## Announcements
The announcement cards are informational starter content. Update their wording and dates when a release, event, or service status is confirmed. Do not announce a feature as live until it has been tested in production.
