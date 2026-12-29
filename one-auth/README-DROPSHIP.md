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
