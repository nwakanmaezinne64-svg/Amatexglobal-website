# PayPal Integration Handover — AmatexGlobal.com

## Status and scope

This is a documentation-only handover. It does not add payment-processing code, create PayPal orders, capture payments, alter checkout, or enable live payments.

The current checkout is an order-review preview. It does not collect payment, submit an order to CJ Dropshipping, calculate shipping/tax, or confirm fulfilment. Keep that wording accurate until a separately reviewed implementation is completed.

The existing CJ authentication check is separate from PayPal. A successful CJ token check does not mean products, inventory, orders, or fulfilment are integrated.

## Existing site constraints

- Repository: `nwakanmaezinne64-svg/Amatexglobal-website`
- Production site: `https://amatexglobal.com/`
- Preserve the existing homepage, catalogue, cart, account authentication, member roles, and all other existing features.
- Do not replace the checkout preview with an unreviewed implementation.
- Keep payment credentials server-side only. Never put secrets in browser JavaScript, HTML, source control, logs, screenshots, or client responses.

## Required review before implementation

An authorized adult account holder and qualified implementer must review the PayPal account eligibility, business details, applicable country support, merchant obligations, privacy requirements, and tax/shipping rules before any payment feature is built or activated. Do not share credentials, one-time codes, card details, or identity documents in GitHub issues or pull requests.

## Proposed future architecture (not implemented)

1. A server-side endpoint creates a PayPal order from server-validated cart data and the configured merchant currency.
2. The browser receives only the PayPal order identifier and the minimum data required by the approved PayPal checkout flow.
3. A server-side capture endpoint validates the order identifier and verifies the PayPal response before marking an order paid.
4. A verified payment record is stored server-side with an idempotency strategy to prevent duplicate captures or duplicate order creation.
5. CJ order submission, inventory checks, shipping calculations, refunds, cancellations, and fulfilment status remain separate workflows and must not run until their own validation and approval steps are complete.
6. Never trust browser-submitted prices, totals, member roles, or payment status.

## Configuration checklist for the authorized account holder

- Confirm the PayPal merchant account is eligible to receive payments for the business and its operating country.
- Create separate sandbox and live application credentials in the official PayPal developer dashboard.
- Store credentials only as Cloudflare Pages environment secrets, using distinct sandbox/live configuration and the correct environment scope.
- Do not paste credentials into this repository, a pull request, chat, browser console, or support ticket.
- Confirm the account's permitted currencies, settlement arrangements, fees, refund process, and dispute process directly with PayPal.

## Sandbox validation plan for a future, separately reviewed implementation

- Use sandbox credentials and sandbox buyer accounts only.
- Test successful approval and capture, declined or cancelled flows, expired approval, duplicate requests, invalid order identifiers, amount/currency mismatch, and server/network errors.
- Verify that a browser cannot mark an order paid by editing client-side data.
- Verify that secrets and access tokens never appear in browser responses or logs.
- Verify that a payment is recorded only after server-side verification.
- Verify that retries do not create duplicate captures or duplicate fulfilment requests.
- Confirm the existing catalogue, cart, member login/logout, and account pages still work.
- Do not switch to live credentials until an authorized adult account holder approves the completed review and tests.

## Acceptance criteria for a future implementation PR

- The PR is reviewed independently and does not silently remove existing features.
- All payment operations are server-side and use official PayPal APIs.
- Server-side validation determines product identifiers, prices, currency, and totals.
- Authentication, authorization, CSRF/origin protections, rate limits, and idempotency are considered and tested.
- Payment state transitions are verified server-side; client callbacks alone never establish a paid order.
- No payment credentials, tokens, or sensitive customer data are committed or logged.
- Checkout text accurately explains whether an order is merely reviewed, payment is pending, payment is verified, or fulfilment has been submitted.
- CJ fulfilment is not triggered until a separately approved and tested workflow confirms payment and validates the order.

## Official references

- PayPal Developer: https://developer.paypal.com/
- PayPal Orders API: https://developer.paypal.com/docs/api/orders/v2/
- PayPal Checkout integration overview: https://developer.paypal.com/docs/checkout/
- Cloudflare Pages environment variables: https://developers.cloudflare.com/pages/configuration/build-configuration/

This document is planning guidance only, not confirmation that PayPal is connected or that AmatexGlobal can currently accept payments.
