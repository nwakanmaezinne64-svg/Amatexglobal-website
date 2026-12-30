# AMATEXGLOBAL Dropshipping Store — setup
The public storefront is at /dropship/. It is a separate destination from AMATEXGLOBAL ONE (/one/).
## CJ connection
1. An authorised adult account manager signs in to the CJ account and creates an API Key in the CJ API app.
2. In Cloudflare, open Workers & Pages → amatexglobal-one-auth → Settings → Variables and Secrets.
3. Add the secret named CJ_API_KEY. Paste the key directly into Cloudflare; never put it in browser JavaScript, GitHub, or chat.
4. Deploy the updated amatexglobal-one-auth Worker and test /api/dropship/products.
The Worker obtains a CJ access token server-side and requests CJ Product List V2. The token is never sent to visitors.
## Current boundary
This release provides the separate public catalogue, supplier product search, country filter, sorting and a local basket. It does NOT take customer payments, create CJ orders, confirm shipping costs, or submit paid fulfilment. Do not accept customer payments or promise automatic fulfilment until payment processing, shipping quotation, order creation/payment, inventory refresh and tracking callbacks have been implemented and tested.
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
