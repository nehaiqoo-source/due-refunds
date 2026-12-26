# DUE.

Juniper Supply marked a ₹4,999 refund as complete. Ledger Bay shows only ₹3,499. DUE helps you check the ₹1,500 difference, ask the store to trace it, and see when the rest arrives.

Live demo: [Refund tracker](https://due-refund-check.vercel.app) · [Juniper Supply](https://due-juniper-shop.vercel.app) · [Ledger Bay](https://due-ledger-bay.vercel.app).

## Import an email or text receipt

Open **Import a refund email or receipt** and select **Try example** or paste an English refund message. DUE also accepts .eml and .txt files up to 1 MB with at most 30,000 characters of message text. It ignores attachments. Use one INR amount per line for best results.

Select **Extract details**. A small naive Bayes classifier trained on English transaction labels runs in the browser. It suggests which amounts were promised, credited or pending. A date parser looks for explicit deadlines. Check every field before calculating. Leave the sample tracker separate from personal records. Imported information stays in the tab and cannot create a ticket.

## Try the demo

All records are fictional. Use sample questions only. DUE never connects to your bank or moves money.

Keep all three sites in the same browser profile and allow popups. Locally, support cases are stored in a session-scoped SQLite database. Juniper stores hosted cases in Neon PostgreSQL. Configure DATABASE_URL on the store project. The owner session stays in the browser. Select **Copy review link** on the support desk to let a second browser read one ticket and mark it under review. Anyone with the link has this access until you reset the case. Ledger credits remain browser-specific.

1. Open the refund tracker and choose a sample case. Approve the store lookup, then the payment lookup.
   The browser executes the declared DUE network to call its named peers; if the graph cannot verify a receipt, DUE labels its direct-read fallback. Activity shows actual consent, read outcomes and graph receipts.
2. Download the evidence JSON if the records match. It can be independently recalculated and is not a signed bank receipt. For the overdue partial case, select **Verify my case**. Check the amounts, edit the message if needed, and confirm the request on Juniper Supply.
3. Open the support desk and mark the case under review. The ₹1,500 is still missing.
4. In Ledger Bay, select **Simulate ₹1,500 credit**. Return to DUE and select **Recheck refund**. The two credits now add up to ₹4,999.

To repeat the demo, reset the case on Juniper Supply and remove the sample credit on Ledger Bay. The other six sample cases cover a refund not yet due, a full refund, pending credit, a cancellation fee, conflicting credit data and an unavailable ledger. DUE does not calculate a shortfall from incomplete or inconsistent records.

## Run locally

Install Node 22+, Python 3 and Chrome. Run `npm ci`, then start everything with one command:

```sh
npm start
```

`npm start` serves the three local sites (`4310`–`4312`) with Python and starts the local MiniLM classifier router on `http://127.0.0.1:4313/v1`, which accepts only `http://127.0.0.1:4310`, `:4311` and `:4312`. Stop both with `Ctrl+C`; if either process fails, the other is stopped and the command exits nonzero. To run only the router, use `npm run start:router`. Ollama with `qwen2.5:1.5b` is optional and only needed for the "Suggest wording with local AI" feature. You can compare records without a model.

Open the [tracker](http://127.0.0.1:4310), [store](http://127.0.0.1:4311) or [ledger](http://127.0.0.1:4312).

## Test the refund flow

Run `npm run check` to validate the generated manifests. Run `node --test tests/*.test.mjs` and `python3 -m unittest discover -s tests -p 'test_*.py'` for the local unit/API checks. With both local servers running, run `node tests/scenarios.cjs`, `node tests/lookup.cjs`, `node tests/agent.cjs`, `node tests/payment.cjs` and `node tests/case.cjs` for the browser flows.

Run `node tests/case.cjs --live` to test the deployed sites in an isolated Chrome profile.

## Deployment

Three Vercel projects build from this repository. Run `node scripts/publish.mjs` with `shopper`, `store` or `payment` as the argument. Each build writes one site to `dist`, rewriting the local MiniLM router (`http://127.0.0.1:4313/v1`) to that site's hosted `/api` endpoint and the optional wording feature to `/api/generate`. For a different deployment, update the domains in `scripts/publish.mjs` and `vercel.json`.

MiniLM classifies which refund field to read; the browser executes the graph and DUE calculates balances directly from the returned records. An optional server-side OpenAI-compatible planner is available via `DUE_AGENT_LLM_ENDPOINT=https://api.openai.com/v1`, `DUE_AGENT_LLM_MODEL` and `DUE_AGENT_LLM_API_KEY`. The optional external planner is disabled by default. Never put a private API key in client scripts, manifests, or Git. The local router never makes paid model calls.

The browser runtime in `runtime/` and build tools in `vendor/` come from [Cognizant's agentic-web](https://github.com/cognizant-ai-labs/agentic-web/tree/2775370b561495317472a1edaf879d1dbf28f353) under their included licenses.

See [DUE Connect](DUE-CONNECT.md) for the reusable, read-only partner capability contract and synthetic integration example.

### Checking a refund again

The calculator runs in your browser. Custom amounts cannot open a ticket. Import a downloaded evidence report to recalculate the result. This checks whether the figures agree, but cannot prove who supplied them.

For an open demo ticket, choose “Allow one recheck on return” before switching tabs. DUE reads both records once when you return. You can cancel before leaving. Closing the page ends the check.

Run `node tests/tools.cjs --live` to test the calculator and evidence import on the deployed site.
