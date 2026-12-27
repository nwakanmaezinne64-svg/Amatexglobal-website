# ONE Country Market — seller live and viewer chat

This change adds the first server-side implementation for seller live sessions and viewer comments.

## Files
- `migrations/0002_one_market_live_chat.sql`: seller profile, live session, chat and report tables.
- `functions/api/market/live.js`: authenticated API for seller setup, seller publish tokens, viewer subscribe tokens, live session listing, chat polling, posting and reporting.

## Required before activation
1. Apply migration 0002 to the AmatexGlobal ONE Pages D1 database.
2. Set server-side Pages environment variables `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET`. Never put these values in browser code.
3. Deploy the LiveKit project/credentials under the authorized account holder's control.
4. Add and test the Country Market interface against these routes.
5. Add moderation review tools and operational reporting before opening chat broadly.

## API
- `GET /api/market/live` — list live sessions.
- `GET /api/market/live?session=<id>&after=<message-id>` — session and new visible chat messages.
- `POST /api/market/live` with `action=seller_profile` — create/update the signed-in member's seller display profile.
- `POST` with `action=start` and `title` — create a seller room and issue a publish token.
- `POST` with `action=viewer_token` and `sessionId` — issue subscribe-only token.
- `POST` with `action=message`, `sessionId`, and `message` — post a viewer comment (12/minute/member).
- `POST` with `action=report`, `chatId`, and optional `reason` — report a chat message.
- `POST` with `action=end` and `sessionId` — end the seller's own session.

The endpoints use the existing Pages member session cookie and D1 member records. They do not rely on ZENVORA's separate account database. A seller profile is opt-in; the browser cannot grant itself another member's identity. Viewer tokens are subscribe-only. Seller tokens are publish-enabled and issued only to a signed-in member with an active seller profile.

## Not yet production-ready
This API alone does not make the feature live. The migration, LiveKit environment configuration, browser interface, moderation workflow, and staging tests must all be completed. No production deployment is performed by this change. The ONE HELP donation section is not modified.
