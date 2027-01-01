# AMATEXGLOBAL Dropshipping Store — setup
The public storefront is at /dropship/. It is a separate destination from AMATEXGLOBAL ONE (/one/).
## CJ connection
1. An authorised adult account manager signs in to the CJ account and creates an API Key in the CJ API app.
2. In Cloudflare, open Workers & Pages → amatexglobal-one-auth → Settings → Variables and Secrets.
3. Add the secret named CJ_API_KEY. Paste the key directly into Cloudflare; never put it in browser JavaScript, GitHub, or chat.
4. Deploy the updated amatexglobal-one-auth Worker and test /api/dropship/products.
The Worker obtains a CJ access token server-side and requests CJ Product List V2. The token is never sent to visitors.
## Current boundary
This release provides the separate public catalogue, supplier product search, country filter, sorting and a local basket. Signed-in customers can send unpaid order requests for administrator review. It does NOT take customer payments, create CJ orders, confirm shipping costs, or submit paid fulfilment. Do not accept customer payments or promise automatic fulfilment until payment processing, shipping quotation, order creation/payment, inventory refresh and tracking callbacks have been implemented and tested.
## Official CJ documentation
- API key: https://developers.cjdropshipping.com/en/api/start/apikey.html
- Token flow: https://developers.cjdropshipping.com/en/api/api2/api/auth.html
- Product sync: https://developers.cjdropshipping.com/en/api/start/Products-Synchronization-Processing.html
- Orders: https://developers.cjdropshipping.com/en/api/start/Orders-Synchronization-Processing.html

## Administrator checkout rehearsal
Visit /payments/checkout-test after signing in as the authorized administrator. It uses CJ variant inventory and freight estimates for one reviewed product variant (1–5 units) and a synthetic delivery address. Quote totals are stored in D1 and derived from the published price; this is not a final customer shipping or tax quote. The table cj_checkout_tests is created on the first successful quote.
For a PayPal rehearsal, add separate sandbox application secrets PAYPAL_SANDBOX_CLIENT_ID and PAYPAL_SANDBOX_CLIENT_SECRET to the CJ backend Worker (not the Pages project). The server uses the sandbox API host exclusively; do not copy live credentials into these names. A sandbox buyer account can approve and then the administrator can capture the recorded sandbox order. No supplier order is created. Production checkout remains disabled.
Run mocked unit and integration tests with: node --test one-auth/tests/checkout.test.mjs
Before approving live checkout: verify current merchant country/eligibility, exact approved variant pricing, stock, final shipping with address and taxes/duties, customer terms, refunds, live payment and order reconciliation, security/rate limits, and fulfilment review with a tested order workflow. Do not collect payments until these gates have been addressed.

## Customer order requests and manual fulfilment
- Store: /dropship/. Sign in using the main site's member account, add approved products to the basket, select a destination, and select **Send unpaid order request**. Only the server's current published prices and signed-in member identity are recorded. The request does not accept a sale, reserve stock, charge payment, or call CJ fulfilment.
- Administrator queue: /dropship/orders.html, linked from the product-import dashboard. Sign into the existing authorized administrator account and reopen this dashboard. The Requested, In fulfilment, Fulfilled and Cancelled indicators count actual persisted requests, refreshing every 30 seconds while the page is open. A request may move to processing or cancellation; processing may move to fulfilled (with confirmation and a real reference) or cancellation. Fulfilment is arranged manually outside this dashboard; no payment is marked collected.
- The Worker uses its existing D1 binding to create the separate `cj_order_requests` table and indexes on its first authorized request (the same additive, lazy-schema pattern as the CJ catalogue and checkout rehearsal). The storefront hides the request button until the public readiness endpoint confirms the table and approved catalogue exist. Open the administrator queue once to initialize persistence; unauthenticated readiness checks do not create records. No schema change or table reset is required for existing catalogue or test checkout data.
- Deploy the existing CJ backend Worker **and** the Pages project from the new repository commit. The route `amatexglobal.com/api/dropship/*`, D1 binding and existing administrator/member sessions must remain configured. Verify unauthenticated administrator requests return 401, then test with authorized customer and administrator accounts before promoting the request workflow publicly. Do not use real payment or fulfilment for a rehearsal.
- Run integration tests using Node 22.13+ (SQLite support): `node --test one-auth/tests/orders.test.mjs`. Existing checkout tests should continue to pass.


## Unattended order assistant (staged release)
The Worker cron in `one-auth/wrangler.toml` runs every five minutes when deployed; open `/dropship/orders.html` as owner to see the last successful run, waiting review count and held order reasons. Each run checks up to ten new unpaid requests against current catalogue records. Missing payment, exact variant, final address, inventory and freight remain explicit holds. The assistant does not change order request statuses, reserve stock, collect real payments or place orders at CJ. Rules-based automation is used for financial safeguards rather than giving an AI discretion over spending.

Optional rehearsal: after confirming the dedicated sandbox account and synthetic test order, set `AUTO_SANDBOX_CAPTURE` to `true` in the deployed backend configuration, retain both `PAYPAL_SANDBOX_*` secrets and the owner email, and deploy. The scheduler checks up to two recent, approved sandbox orders per run, uses the existing verified capture and stable idempotency reference, and records outcome. Unapproved or uncertain payments are held. This is sandbox only: no supplier submission follows. Set the variable to false to stop sandbox capture; review continues. Use the admin orders dashboard to check the heartbeat and the checkout rehearsal to see the recorded sandbox capture.

Before enabling real unattended fulfilment, implement a customer checkout carrying exact CJ variant, quantity, shipping address, final cost/tax/fees and verified merchant payment; verify PayPal webhooks, recheck completed capture and refund/reversal status immediately before purchase; match a live order to an immutable internal ID; obtain CJ's current exact freight, inventory and payable total, with owner-approved per-order/day spend limits and minimum profit; implement supplier order/cart/payment reconciliation and shipment tracking, plus exception notifications, refunds, audit and emergency pause. Verify live merchant eligibility and CJ authorization. The implementation must never guess variants, shipping, supplier fees or payment status. Test the full flow with no real orders first. This change deliberately leaves production checkout and CJ purchase disabled.
Official integration references: https://developers.cjdropshipping.com/en/api/start/Orders-Synchronization-Processing.html and https://developer.paypal.com/payment-methods/webhooks/

Run all regression and automation tests: `node --test one-auth/tests/*.test.mjs` (Node 22.13+). Deploy both backend Worker (with cron) and Pages from the reviewed commit; check the first heartbeat after five minutes. Deployment and live credentials are not performed by unit tests.


### Store referral and loyalty programme

The customer dashboard is `/dropship/rewards.html`. Members can create a unique shareable link and link an invitation before their first order request. The same site-member account is used for orders and rewards. The administrator dashboard is `/dropship/rewards-admin.html`, linked from order management and product import. It uses the existing administrator authorization.

The existing D1 binding stores additive `cj_reward_members`, `cj_reward_referrals`, and `cj_reward_purchases` tables (initialized on authenticated access, no migration or new binding required). One point per whole verified USD of merchandise; 100 inviter points and 50 referred-customer points once per qualified referral. Tiers: Member, Silver (500), Gold (1500). No points for registrations, unpaid requests, sandbox payments, cancelled orders, or unverified fulfilment. There is no cash value, credit, coupon, or redemption yet. Admin must separately verify actual settled payment, delivered order, expired return window, net merchandise amount no higher than request estimate, and unique payment reference. Record a reversal on refund/chargeback/correction; reversal is terminal for that verification and changes only points, not payments. A different still-qualified purchase retains the one-time referral bonus. No actual payments or supplier calls take place in the rewards module.
