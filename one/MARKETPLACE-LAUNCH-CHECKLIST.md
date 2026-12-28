# AMATEXGLOBAL ONE — marketplace launch checklist

## Included in the storefront update
- Search active listings by product title, description, category or seller.
- Filter by seller country and category.
- Sort by newest, price or product name.
- Add products to a temporary basket and adjust quantities.
- Submit each basket line as a separate unpaid order request.
- Review buyer/seller order status and delivery updates.
- Show a clear message when the API route is returning an HTML page instead of JSON.

## What this release does not do
- It does not collect card, wallet or bank payments.
- It does not create a payment intent, charge a customer, issue refunds or verify a transaction.
- It does not calculate shipping, taxes, customs charges or final delivery costs.
- It does not provide persistent baskets; the basket clears when the page is refreshed.
- It does not upload image files. Listings can use an HTTPS image URL.

## Required before product listings can be published in production
1. Deploy the dedicated `one-auth` Cloudflare Worker.
2. Confirm the D1 database exists and apply migrations `0001_auth.sql` and `0002_market.sql`.
3. Bind the Worker to `amatexglobal.com/api/auth/*` and `amatexglobal.com/api/market/*`.
4. Configure Google OAuth secrets in Cloudflare Worker secrets and register the exact callback URL.
5. Test Google sign-in, seller listing creation, public listing browse, stock checks, buyer order requests, seller status updates and buyer visibility using test accounts.
6. Confirm privacy, seller terms, prohibited-products rules, customer support and product accuracy processes.

## Required before paid checkout
1. Choose a payment provider supported for the business's registered country and customer markets.
2. Have the payment provider account opened and verified by its eligible legal account holder. Do not share account passwords, API secrets or card data in source code or chat.
3. Confirm supported currencies, settlement countries, fees, refund/dispute process and provider terms.
4. Implement payment creation on the server only. Never trust a browser-supplied price or a client-side "paid" flag.
5. Verify provider-signed webhooks on the server, make webhook processing idempotent, and reconcile the provider's transaction status before marking an order paid.
6. Store only the minimum payment references and status needed; never store raw card numbers or security codes.
7. Test successful, declined, cancelled, duplicate-webhook, refund and delayed-payment scenarios in the provider's test environment.
8. Enable live mode only after the provider account holder and site owner have reviewed and approved the production setup.

## Important
The current marketplace Worker creates unpaid order requests and explicitly returns a message that no payment was collected. Keep that wording visible until a provider-backed checkout has been implemented, configured and tested.
