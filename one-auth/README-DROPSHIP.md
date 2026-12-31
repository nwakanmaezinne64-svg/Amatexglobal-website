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
