# DUE.

Juniper Supply marked a ₹4,999 refund as complete. Ledger Bay shows only ₹3,499. DUE helps you check the ₹1,500 difference, ask the store to trace it, and see when the rest arrives.

[Refund tracker](https://due-refund-check.vercel.app) · [Juniper Supply](https://due-juniper-shop.vercel.app) · [Ledger Bay](https://due-ledger-bay.vercel.app)

## Try the demo

All records are fictional. Use sample questions only. DUE never connects to your bank or moves money.

Keep all three sites in the same browser profile and allow popups. Each site saves its own demo records in your browser.

1. Open the refund tracker. Approve the store lookup, then the payment lookup.
2. Select **Verify my case**. Check the amounts, edit the message if needed, and confirm the request on Juniper Supply.
3. Open the support desk and mark the case under review. The ₹1,500 is still missing.
4. In Ledger Bay, select **Simulate ₹1,500 credit**. Return to DUE and select **Recheck refund**. The two credits now add up to ₹4,999.

To repeat the demo, reset the case on Juniper Supply and remove the sample credit on Ledger Bay.

## Run locally

Install Node 22+, Python 3 and Chrome. For local AI features, run Ollama with `qwen2.5:1.5b`. You can compare records without a model.

Run `npm ci`, then `npm start`. Open the [tracker](http://127.0.0.1:4310), [store](http://127.0.0.1:4311) or [ledger](http://127.0.0.1:4312).

## Test the refund flow

Run `npm run check` to validate the generated manifests. With the local server running, run `node tests/lookup.cjs`, `node tests/agent.cjs`, `node tests/payment.cjs` and `node tests/case.cjs`.

Run `node tests/case.cjs --live` to test the deployed sites in an isolated Chrome profile.

## Deployment

Three Vercel projects build from this repository. Run `node scripts/publish.mjs` with `shopper`, `store` or `payment` as the argument. Each build writes one site to `dist`. For a different deployment, update the domains in `scripts/publish.mjs` and `vercel.json`.

On Vercel, MiniLM identifies what you're asking about and selects from prewritten responses. DUE calculates balances directly from the records.

The browser runtime in `runtime/` and build tools in `vendor/` come from [Cognizant's agentic-web](https://github.com/cognizant-ai-labs/agentic-web/tree/2775370b561495317472a1edaf879d1dbf28f353) under their included licenses.
