# AmatexGlobal AI customer care

Public live chat: /support/chat/. The main website, store and private support inbox link to it. The homepage assistant calls the same API.

## Deployment
Deploy the existing Pages project and the one-auth Worker on main. The Worker uses Cloudflare Workers AI via the AI binding and the existing DB binding. AI_SUPPORT_ENABLED=true enables the model; set it to false and redeploy the Worker to disable AI generation. No additional secret is required for the AI binding when Workers AI is available to the Cloudflare account. Do not upgrade a plan without owner approval.

## Scope and safeguards
The assistant answers general questions, not private account or order queries. It does not take payments, submit orders, change customer records or send WhatsApp messages. Personal details, account issues and payment-related questions are directed to human support. Chat history is temporary on the customer page; only limited recent general questions are supplied for context. Daily API quotas are 80 model calls overall and 10 per visitor (hashed connection identifier); they are application limits rather than a guarantee about account-wide Cloudflare charges. AI availability, rate limits and failures are disclosed in the chat. Verify live responses separately from unit tests.

WhatsApp remains a human contact link. Business messaging automation requires a separate authorized business account and integration.

## Testing
Run node --test one-auth/tests/customer-ai.test.mjs and the existing checkout, orders, automation and private support tests. After deployment, open /support/chat/, check AI availability and ask a general question. Confirm a payment or private order question routes to human guidance rather than an AI answer.
