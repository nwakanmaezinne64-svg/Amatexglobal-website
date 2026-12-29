# AMATEXGLOBAL Dropshipping Store — setup
The public storefront is at /dropship/. It is separate from AMATEXGLOBAL ONE (/one/).
## CJ connection and deployment
1. An authorised adult account manager keeps the CJ API key in Cloudflare Worker secrets as CJ_API_KEY; never put it in browser JavaScript, GitHub, or chat.
2. Deploy the updated amatexglobal-one-auth Worker and the Pages site from main.
3. Apply the new D1 migration in one-auth/migrations/0004_dropship_products.sql to the configured database.
4. Verify /api/dropship/catalogue while signed in as the configured administrator and verify /api/dropship/products returns only published products.
## Product import workflow
- Open /dropship/admin.html and sign in with the configured ADMIN_EMAIL account.
- Search the CJ catalogue and choose Import as draft.
- Review each imported product, enter its customer-facing retail price, and publish it.
- Draft and archived products remain hidden from the public storefront.
- The public storefront reads approved products from D1; it no longer exposes the unreviewed supplier catalogue to visitors.
## Current boundary
This feature imports and publishes catalogue listings only. It does NOT take customer payments, calculate final shipping, create CJ orders, reserve stock, or submit paid fulfilment. Do not accept customer payments or promise automatic fulfilment until those flows are separately implemented and tested.
## Official CJ documentation
- Product List V2 and product query: https://developers.cjdropshipping.com/en/api/api2/api/product.html
- Product synchronization: https://developers.cjdropshipping.com/en/api/start/Products-Synchronization-Processing.html
- CJ listing APIs: https://developers.cjdropshipping.com/en/api/api2/api/listed.html
- Orders synchronization: https://developers.cjdropshipping.com/en/api/start/Orders-Synchronization-Processing.html
