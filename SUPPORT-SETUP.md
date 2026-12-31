# AmatexGlobal private support inbox

Open /support/ as a signed-in customer to start a private conversation. Use an existing administrator account (or the site's administrator Google sign-in) to see the customer inbox, find conversations, and reply. Messages are text-only and refresh every twenty seconds while the page is visible. Replies are not automatic and no external messages, phone calls or push notification deliveries are generated. Customers cannot view each other's messages or select other recipients.

The Pages function /api/support uses the existing member database (D1 DB binding) and session cookie. The additive support message table and indexes are created on the first authorised request. No existing member data is replaced. The endpoint verifies the member's active status, role, conversation ownership and origin; it limits text size, message frequency and daily volume, and rejects duplicate request references with changed content.

Run local tests with Node 22.13+: node --test tests/support.test.mjs. After deployment confirm an unsigned visitor gets 401, then use two authorized test customer accounts and an authorized administrator to verify private messaging and replies before real customer use. Do not send real personal/payment data during testing. Regular account controls govern access; restrict administrator roles to trusted staff. A future retention/deletion policy and moderation workflow should be established before broad rollout. Private here means restricted to the customer and authorized administrators; it is not end-to-end encrypted.

No personal telephone number is published by this release.
