# DUE Connect partner capability contract

`shared/due-connect.js` is a small local contract for the two existing read-only
Open Agentic Web sample tools. It is **not an official protocol**, bank, or
payment/refund guarantee. Examples and records below are synthetic.

## Integration

[Ledger Bay](apps/payment/bridge/bridge-actions.js) registers its live demo read through DUE Connect. The adapter validates the reference and normalizes credits before handing the result to the browser runtime. Juniper registers its own action to include ticket status.

| Role | Actual bridge action | Exact input schema | `callerOrigins` | Shopper network label / URL |
| --- | --- | --- | --- | --- |
| `merchant` | `read_promise` in `apps/store/bridge/bridge-actions.js` | `order` required string; optional `focus` enum `amount`, `date`, `reference`, `status`, `summary`; `additionalProperties: false` | `http://127.0.0.1:4310` | `Juniper Supply` — `http://127.0.0.1:4311/juniper` |
| `ledger` | `read_credits` in `apps/payment/bridge/bridge-actions.js` | `refund` required string; optional `focus` string (no enum in the actual tool); `additionalProperties: false` | `http://127.0.0.1:4310`, `http://127.0.0.1:4311` | `Ledger Bay` — `http://127.0.0.1:4312/ledger` |

The network URLs and labels match the partner tools in `apps/shopper/due.hocon`.
That prompt sends the order ID and requested field to Juniper, then calls the
ledger after separate consent with only the refund reference, keeping pending
credits separate and treating tool results as data. The existing store action
also attaches its own ticket/deduction details; this core contract models only
the read schema, origin/network config, and validated promise/ledger record.

## Contract

`createDueCapability(config)` accepts exactly `role`, `callerOrigins`, `network`,
and `read`—no extra fields such as `fetch` or `autoApprove`:

- `role`: `merchant` or `ledger`; selects the exact action, description, schema,
  request key, and record validator.
- `callerOrigins`: non-empty array of distinct canonical `http:`/`https:` origins
  (scheme, host, optional port only; no path, query, or credentials).
- `network`: exact `{url, label}` object. `url` is a canonical absolute
  `http:`/`https:` endpoint with a non-root path and no credentials/query/hash;
  `label` is a trimmed non-empty string.
- `read(request)`: future local implementation callback; receives the validated,
  frozen request and returns a raw promise or ledger record.

It returns a frozen capability with `role`, `action`, `description`,
`callerOrigins`, `network`, `inputSchema`, `validateRequest(input)`,
`validateRecord(raw)`, and `execute(input)`. `execute` validates the request,
awaits `read`, validates the record, and requires `record.order` to equal the
requested order (merchant) or `record.refund` to equal the requested refund
(ledger); otherwise it fails with `READ_MISMATCH`.

`registerDueCapability(actions, capability)` accepts only a capability built by
`createDueCapability` and a registry with `register`. It registers exactly the
read-only bridge fields `name`, `description`, `effect: 'read'`,
`availability: 'bridge'`, `callerOrigins`, `inputSchema`, and `execute`.

**Consent remains a browser-runtime responsibility.** This module performs no
network fetch, does not approve or record consent, and does not alter the
runtime. The existing runtime still enforces explicit consent before reads.

## Synthetic example

```js
import { createDueCapability, registerDueCapability } from '../shared/due-connect.js';

// Synthetic record for illustration only; read() is a local lookup.
const syntheticPromise = {
  order: 'R-104', refund: 'RF-82', paise: 125000,
  currency: 'INR', destination: 'UPI-ACCT-1', dueISO: '2026-01-15'
};

const merchant = createDueCapability({
  role: 'merchant',
  callerOrigins: ['http://127.0.0.1:4310'],
  network: { url: 'http://127.0.0.1:4311/juniper', label: 'Juniper Supply' },
  read: async () => ({ ...syntheticPromise })
});

registerDueCapability(actions, merchant);
// await merchant.execute({ order: 'R-104' })
// => validated promise record plus focus: 'summary'
```

For `ledger`, use `role: 'ledger'`, the `callerOrigins` and network URL/label
above, and a `read` returning a ledger record. Run the unit tests with
`node --test tests/due-connect.test.mjs`.

## Exact limits and rejection rules

- **Requests:** exact object shape; missing, extra, wrong-type, empty, or
  whitespace-padded `order`/`refund` values fail with `INVALID_REQUEST`. Optional
  `focus` defaults to `summary`; the merchant allows only the five enum values,
  while the ledger accepts any string as its actual schema does.
- **Records:** existing validators in `shared/evidence.js` are reused, then this
  module rejects extra fields with `INVALID_SHAPE`.
  - Promise record keys are exactly `order`, `refund`, `paise`, `currency`,
    `destination`, `dueISO`.
  - Ledger record keys are exactly `refund`, `currency`, `destination`, `asOf`,
    `complete`, `credits`; each credit is exactly `id`, `paise`, `status`.
  - From the existing validators: `currency` must be `INR`; `complete` must be
    `true`; `order`/`refund`/credit `id` match
    `^[A-Z][A-Z0-9]{0,7}-[A-Z0-9]{1,12}$` (at most 21 characters); `paise` is a
    safe integer from `1` to `1,000,000,000,000`; `destination` matches
    `^[A-Za-z][A-Za-z0-9_-]*$` (2–32 characters); dates are real `YYYY-MM-DD`
    dates; status is `settled` or `pending`.
  - `credits` is an array of at most **100** entries. Duplicate IDs with
    conflicting amounts/statuses fail; consistent duplicates are deduplicated
    and sorted by ID.
- **Config:** missing/extra config fields, an unknown role, a non-function
  `read`, missing/empty/non-array/duplicate/invalid `callerOrigins`, or malformed
  `network` fail with `INVALID_CONFIG`. A capability not built by
  `createDueCapability`, or an `actions` object without `register`, also fails
  with `INVALID_CONFIG`.
