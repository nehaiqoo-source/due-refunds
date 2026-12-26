# DUE.

A shopper checks a ₹4,999 refund against ₹3,499 in settled credits, reviews the ₹1,500 gap and submits a sample support case. All records are fictional. No real bank access or money transfers.

[Refund tracker](https://due-refund-check.vercel.app) · [Juniper Supply](https://due-juniper-shop.vercel.app) · [Ledger Bay](https://due-ledger-bay.vercel.app)

## Try the demo

Approve the store and payment lookups separately. Select **Verify my case**, review the message, and confirm on Juniper. Keep the same browser profile. Open the support desk to mark the case under review. Simulate a credit on Ledger Bay, then recheck from DUE. Reset the sample case and credit on their respective sites to repeat.

## Local setup

Use Node 22+, Python 3, Chrome and Ollama with qwen2.5:1.5b. Run npm ci, then npm start. Open http://127.0.0.1:4310 for the shopper, 4311 for the store and 4312 for the ledger. Direct comparisons work without a model.

Run npm run check to check generated manifests. Run node tests/lookup.cjs, node tests/agent.cjs, node tests/payment.cjs and node tests/case.cjs against the running local server.

## Deployment

Three Vercel projects build the same repository. Run node scripts/publish.mjs with shopper, store or payment as its argument. Output goes to dist. Replace the domains in scripts/publish.mjs and vercel.json for another deployment. Vercel functions run the MiniLM encoder to rank question intents and select reviewed wording. Allow popup windows for partner reads so that each site can read its own browser storage. Use only fictional questions. The AI never calculates displayed balances.

The runtime and builder in vendor come from [Cognizant's agentic-web](https://github.com/cognizant-ai-labs/agentic-web/tree/2775370b561495317472a1edaf879d1dbf28f353) under their included licenses.

Run `node tests/case.cjs --live` to exercise the production flow in an isolated Chrome profile. Allow partner popups. The hosted AI uses a sentence encoder for intent classification and template selection. It does not generate free-form answers.
