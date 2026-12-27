# DUE

**Did the whole refund reach your account?**

A store promises ₹4,999. Your statement shows a credit for exactly that amount, but it’s a personal transfer. The credit carrying the store’s reference is only ₹3,499. DUE helps you spot the ₹1,500 gap and ask the store to trace it without sharing your entire statement.

[Try the sample case](https://due-refund-check.vercel.app/demo.html) · [Check your own documents](https://due-refund-check.vercel.app/) · [Register a merchant](https://due-juniper-shop.vercel.app/merchant.html#register)

![DUE compares a ₹4,999 promise from Juniper Supply with a ₹3,499 credit from Ledger Bay](showcase/01-network.png)

## Try it in a minute

Open the [interactive demo](https://due-refund-check.vercel.app/demo.html) in Chrome and allow popups. Leave **R-104** selected. Approve the Juniper lookup, then the Ledger Bay lookup. Look for **₹1,500 missing**. Open **Activity** to see what each site returned. You don’t need a bank account, API key or personal files.

For a harder case, choose **R-109**. When the credit records disagree, DUE shows **Payment not verified** instead of guessing how much is missing.

## What runs where

| Site | Job | Public files |
| --- | --- | --- |
| [DUE](https://due-refund-check.vercel.app/) | Checks a refund and shows the evidence behind the balance | [Manifest](https://due-refund-check.vercel.app/agent-manifest.json) · [Network](https://due-refund-check.vercel.app/due.network.json) |
| [Juniper Supply](https://due-juniper-shop.vercel.app/merchant.html) | Records a merchant’s promise and handles support requests | [Manifest](https://due-juniper-shop.vercel.app/agent-manifest.json) · [Network](https://due-juniper-shop.vercel.app/juniper.network.json) |
| [Ledger Bay](https://due-ledger-bay.vercel.app/connect/index.html) | Reads statements locally and returns the credits a shopper approves | [Manifest](https://due-ledger-bay.vercel.app/agent-manifest.json) · [Network](https://due-ledger-bay.vercel.app/ledger.network.json) |

The sample tracker runs a graph in the [browser runtime](https://due-refund-check.vercel.app/runtime/index.js). Its read actions are documented in [DUE Connect](DUE-CONNECT.md). The connected invoice workflow uses the same runtime’s [action bridge](https://due-refund-check.vercel.app/runtime/action-transport.js) across three origins.

1. [DUE](apps/shopper/connected.js) calls `read_order` with a private access key and checks the returned order against the invoice.
2. [Ledger Bay](apps/payment/connect/actions.js) receives the merchant, reference, promised amount and dates through `review_credits`. It returns the reference and selected dates and amounts. The statement and its password stay in Ledger Bay.
3. [Juniper](apps/store/connect/actions.js) previews the evidence for `submit_request`. Only confirmation saves a request. A reply changes the ticket status. The shopper must recheck the credits to change the balance.

## Reproduce the connected case

Use the [sample order](apps/store/orders-template.csv) with the [first statement](showcase/2-Ledger.csv) and [updated statement](showcase/3-Ledger-updated.csv). Download the raw CSV files. These fictional records use order **JS-5101**. The sample tracker above uses a separate fixture.

| Find the right credit | Verify the second payment |
| --- | --- |
| ![The smaller credit matches the refund reference](showcase/04-credits.png) | ![Two selected credits equal the promised amount](showcase/08-match.png) |
| Select the ₹3,499 Juniper credit. Leave the personal transfer unchecked. | Reopen Ledger Bay with only the updated file. Select ₹3,499 and ₹1,500. |

1. In Juniper, create a workspace and save the private merchant key. Anyone with this key can manage the workspace. There’s no password recovery. Sign in again with the key after a reload.
2. Enter an INR order or import the [CSV template](apps/store/orders-template.csv). Approval records a refund promise. It cannot initiate a transfer. Send the private link only to the intended customer. Anyone with the link can read that order, submit one request and read replies until the merchant replaces or revokes the link.
   To include access in a PDF, choose **Print private DUE invoice** while the link is visible and save as PDF. Protect this copy like the private link. The ordinary **Print invoice** leaves out the access code.
3. Customers can upload that PDF on the [DUE homepage](https://due-refund-check.vercel.app/) and click **Connect Juniper and Ledger Bay**. DUE checks the order against the invoice and opens Ledger Bay in the same popup. Older Juniper Supply invoices need a private link. Other invoices without a code stay in document review. Alternatively, the customer opens the link in DUE and approves the Juniper lookup. DUE uses the Open Agentic Web action bridge with fixed tools on each partner origin. This flow doesn’t send private details to a language model. Confirm the merchant independently. Anyone can create a workspace and enter a store name.
4. Open Ledger Bay from DUE. The window receives the merchant name, refund reference, promised amount and two dates. Review up to five statements for one account within three minutes. Select the matching settled credits and approve sharing their dates and amounts. The files and transaction descriptions stay in Ledger Bay. If you open Ledger Bay on its own, you can explore statements without sharing them.
5. DUE compares your selections with the approved amount. For a gap, review the evidence and confirm submission in Juniper. The merchant can refresh orders, review the selected credits and reply. Reopen the private link and refresh the order to see the response. Checking another statement updates your comparison. It doesn’t overwrite an existing ticket.

This beta relies on user-entered records. It does not verify merchant identity, settlement or ownership of an account. Keep customer names, banking credentials and full card numbers out of order fields and replies. Juniper stores order data, submitted credit dates and amounts, and replies in PostgreSQL until the merchant deletes the order or workspace. Revocation stops future lookups but cannot recall previously shared records. Use the standalone checker below for stores without a Juniper link.

## Check your own refund

Choose [Check my refund](https://due-refund-check.vercel.app/) to compare a refund message with an INR statement. Paste the message or choose a .txt, .eml, PDF, PNG, JPG or WebP file. Review the merchant, refund reference, amount and due date. You can enter these yourself.

You can also add the original purchase invoice. A purchase total can differ from the promised refund, so DUE keeps them separate. For bills and confirmations, the browser runs English OCR on images and scanned pages with no usable text. Use a PDF of up to five pages or an image up to 10 MB. Check every suggested field, especially digits and dates.

Choose a CSV with Date, Description and Credit columns, or a text PDF with a separate credit column or amounts marked CR. Use one account at a time. The reader accepts up to 10 MB, 60 PDF pages and 2,000 detected credits. Bank statements need selectable text. Scanned bank statements won’t work.

For a password-protected invoice, refund confirmation or statement, enter the PDF’s opening password when prompted. DUE uses it in the browser for that file only. You can retry or cancel. The [fictional test PDF](tests/fixtures/protected-sample.pdf) opens with `DUE-sample-42`.

DUE ranks credits by reference, merchant, amount and proximity to the due date. A partial credit with the right reference ranks above an unrelated transfer for the full amount. DUE flags repeated entries with the same date, amount and description and lets you select one per group. If two identical entries really are separate payments, check with the bank before using this report.

The tests in `tests/bank-layouts.test.mjs` use synthetic rows and PDF column positions inspired by SBI, HDFC, ICICI and Axis layouts. We haven’t verified them against actual exports from these banks. Formats vary. Check each credit against the original statement. Select only settled credits for this refund, or explicitly confirm that you found none. A gap tells you how much you couldn’t match. A pending payment, an incomplete date range or a misread row can also explain a gap.

Your files stay in the browser. Personal PDF and JSON reports can contain full references. Keep them for your own records. **Clear my data** resets the page. It doesn’t delete downloads or clear your clipboard.

## Contact merchant support

If part of your refund is still unmatched, choose **Prepare complaint**. The Refund Recovery Kit offers a short chat message, a detailed complaint and a follow-up. Review the figures and choose whether to include purchase details, merchant names or the last four characters of eligible IDs. The optional ticket ID appears only as a suffix in the follow-up.

After checking the preview, copy the message and paste it into the merchant’s official support form. You can edit it there. If the form accepts attachments, add **DUE-refund-support.pdf**. It includes the detailed letter, the refund calculation, selected statement dates and amounts, source rows or pages and a timeline. It leaves out account information from the statement, transaction descriptions, original documents and unrelated payments.

DUE doesn’t submit complaints. The PDF summarises what you selected. If the merchant requests original proof, share only the relevant redacted confirmation or credit. Save your support ticket ID privately.

No provider API key is required for document checks or the default demo agents. The optional external planner needs a server-side key.

## Try the calculator in Explore demo

Open **Import a refund email or receipt** and select **Try example** or paste an English refund message. DUE also accepts .eml and .txt files up to 1 MB with at most 30,000 characters of message text. It ignores attachments. Use one INR amount per line for best results.

Select **Extract details**. A small naive Bayes classifier trained on English transaction labels runs in the browser. It suggests which amounts were promised, credited or pending. A date parser looks for explicit deadlines. Check every field before calculating. Your message stays in the tab. Only the sample tracker can open a ticket.

## Try the demo

On either partner site, select a sample case and choose **Check this case in DUE**. The preview shows what the partner can return. Opening the link selects the same order in DUE and waits for your permission.

For R-104, Juniper returns the refund reference RF-82. DUE asks again before using that reference to request credits from Ledger Bay. Each result links back to its source. **Browser graph** shows the last eight characters of the read receipt ID. **Direct lookup** means the graph couldn’t verify a receipt and DUE used the fallback. The personal document checker stays separate from these calls.

All records in Explore demo are fictional. Use sample questions only. DUE never connects to your bank or moves money.

Keep all three sites in the same browser profile and allow popups. Locally, support cases are stored in a session-scoped SQLite database. Juniper stores hosted cases in Neon PostgreSQL. Configure DATABASE_URL on the store project. The owner session stays in the browser. Select **Copy review link** on the support desk to let a second browser read one ticket and mark it under review. Anyone with the link has this access until you reset the case. Ledger credits remain browser-specific.

1. Select **Explore demo** at the top right and choose a sample case. Approve the store lookup, then the payment lookup.
   Watch the amounts appear under Juniper Supply and Ledger Bay. If the browser can’t verify a network receipt, DUE labels the direct lookup. Open **Activity** to see what you approved and which records came back.
2. Download the JSON report to check the math later. It can’t verify who issued the records. For the overdue partial case, select **Verify my case**. Check the amounts, edit the message if needed, and confirm the request on Juniper Supply.
3. Open the support desk and mark the case under review. The ₹1,500 is still missing.
4. In Ledger Bay, select **Simulate ₹1,500 credit**. Return to DUE and select **Recheck refund**. The two credits now add up to ₹4,999.

To repeat the demo, reset the case on Juniper Supply and remove the sample credit on Ledger Bay. The other six sample cases cover a refund not yet due, a full refund, pending credit, a cancellation fee, conflicting credit data and an unavailable ledger. DUE does not calculate a shortfall from incomplete or inconsistent records.

## Run locally

Use Node 22.13+ with built-in SQLite. The connected merchant service listens on 127.0.0.1:4314 and stores local records under `work/`. Only the hosted Juniper project needs `DATABASE_URL` for connected refunds. Use `node tests/connected.cjs` locally or add `--live` for an isolated synthetic workspace on the deployed sites. The test deletes its workspace afterwards.

Install Node 22.13+, Python 3 and Chrome. Run `npm ci`, then start everything with one command:

```sh
npm start
```

`npm start` serves the three local sites (`4310`–`4312`) with Python and starts the local MiniLM classifier router on `http://127.0.0.1:4313/v1`, which accepts only `http://127.0.0.1:4310`, `:4311` and `:4312`. Stop the services with `Ctrl+C`; if a process fails, the others stop and the command exits nonzero. To run only the router, use `npm run start:router`. Ollama with `qwen2.5:1.5b` is optional and only needed for the "Suggest wording with local AI" feature. You can compare records without a model.

Open the [tracker](http://127.0.0.1:4310), [store](http://127.0.0.1:4311) or [ledger](http://127.0.0.1:4312).

## Test the refund flow

Run `npm run check` to validate the generated manifests and `npm run test:unit` for the JavaScript and Python tests. With the local sites and router running, use `npm run test:browser` to check all three sites in Chrome. The partner tests check five screen widths and switch the selected order on both sites.

Run `node tests/case.cjs --live` to test the hosted ticket flow in an isolated Chrome profile. Use `node tests/partners.cjs --live` to check Juniper Supply and Ledger Bay.

## Deployment

Three Vercel projects build from this repository. Run `node scripts/publish.mjs` with `shopper`, `store` or `payment` as the argument. Each build writes one site to `dist`, rewriting the local MiniLM router (`http://127.0.0.1:4313/v1`) to that site's hosted `/api` endpoint and the optional wording feature to `/api/generate`. For a different deployment, update the domains in `scripts/publish.mjs` and `vercel.json`.

MiniLM identifies which refund detail you asked for. The browser runs the network and calculates the balance from the records it receives. An optional server-side OpenAI-compatible planner is available via `DUE_AGENT_LLM_ENDPOINT=https://api.openai.com/v1`, `DUE_AGENT_LLM_MODEL` and `DUE_AGENT_LLM_API_KEY`. The optional external planner is disabled by default. Never put a private API key in client scripts, manifests, or Git. The local router never makes paid model calls.

The browser runtime in `runtime/` and build tools in `vendor/` come from [Cognizant's agentic-web](https://github.com/cognizant-ai-labs/agentic-web/tree/2775370b561495317472a1edaf879d1dbf28f353) under their included licenses.

See [DUE Connect](DUE-CONNECT.md) for an example of connecting a read-only store or payment agent.

### Checking a refund again

The calculator runs in your browser. Custom amounts cannot open a ticket. Import a downloaded evidence report to recalculate the result. This checks whether the figures agree, but cannot prove who supplied them.

For an open demo ticket, choose “Allow one recheck on return” before switching tabs. DUE reads both records once when you return. You can cancel before leaving. Closing the page ends the check.

Run `node tests/tools.cjs --live` to test the calculator and evidence import on the deployed site.
