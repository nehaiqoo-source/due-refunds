import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DUE_CONNECT_ROLES,
  createDueCapability,
  registerDueCapability
} from '../shared/due-connect.js';

const PROMISE = Object.freeze({
  order: 'R-104',
  refund: 'RF-82',
  paise: 125000,
  currency: 'INR',
  destination: 'UPI-ACCT-1',
  dueISO: '2026-01-15'
});

const LEDGER = Object.freeze({
  refund: 'RF-82',
  currency: 'INR',
  destination: 'UPI-ACCT-1',
  asOf: '2026-02-01',
  complete: true,
  credits: Object.freeze([
    Object.freeze({ id: 'CR-1', paise: 50000, status: 'settled' }),
    Object.freeze({ id: 'CR-2', paise: 25000, status: 'pending' })
  ])
});

const LEDGER_SCHEMA = {
  type: 'object',
  properties: {
    focus: { type: 'string' },
    refund: { type: 'string', description: 'Exact refund reference including dash' }
  },
  required: ['refund'],
  additionalProperties: false
};

const MERCHANT_SCHEMA = {
  type: 'object',
  properties: {
    order: { type: 'string', description: 'Exact order ID including the dash' },
    focus: { type: 'string', enum: ['amount', 'date', 'reference', 'status', 'summary'] }
  },
  required: ['order'],
  additionalProperties: false
};

function merchantConfig(overrides = {}) {
  return {
    role: 'merchant',
    callerOrigins: ['http://127.0.0.1:4310'],
    network: { url: 'http://127.0.0.1:4311/juniper', label: 'Juniper Supply' },
    read: async () => ({ ...PROMISE }),
    ...overrides
  };
}

function ledgerConfig(overrides = {}) {
  return {
    role: 'ledger',
    callerOrigins: ['http://127.0.0.1:4310', 'http://127.0.0.1:4311'],
    network: { url: 'http://127.0.0.1:4312/ledger', label: 'Ledger Bay' },
    read: async () => ({ ...LEDGER, credits: LEDGER.credits.map(row => ({ ...row })) }),
    ...overrides
  };
}

function collector() {
  const tools = [];
  return { tools, register(tool) { tools.push(tool); } };
}

function hasCode(code, pattern) {
  return error => error.code === code && (!pattern || pattern.test(error.message));
}

test('merchant capability matches the actual read_promise schema and origins', () => {
  assert.deepEqual(DUE_CONNECT_ROLES, ['merchant', 'ledger']);
  const capability = createDueCapability(merchantConfig());
  assert.equal(capability.role, 'merchant');
  assert.equal(capability.action, 'read_promise');
  assert.deepEqual(capability.inputSchema, MERCHANT_SCHEMA);
  assert.deepEqual(capability.callerOrigins, ['http://127.0.0.1:4310']);
  assert.deepEqual(capability.network, {
    url: 'http://127.0.0.1:4311/juniper',
    label: 'Juniper Supply'
  });
  assert.deepEqual(capability.validateRequest({ order: 'R-104' }), {
    order: 'R-104',
    focus: 'summary'
  });
  assert.deepEqual(capability.validateRequest({ order: 'R-104', focus: 'reference' }), {
    order: 'R-104',
    focus: 'reference'
  });
});

test('ledger capability matches the actual read_credits schema and keeps focus open', () => {
  const capability = createDueCapability(ledgerConfig());
  assert.equal(capability.role, 'ledger');
  assert.equal(capability.action, 'read_credits');
  assert.deepEqual(capability.inputSchema, LEDGER_SCHEMA);
  assert.deepEqual(capability.callerOrigins, [
    'http://127.0.0.1:4310',
    'http://127.0.0.1:4311'
  ]);
  assert.deepEqual(capability.network, {
    url: 'http://127.0.0.1:4312/ledger',
    label: 'Ledger Bay'
  });
  assert.deepEqual(capability.validateRequest({ refund: 'RF-82', focus: 'anything' }), {
    refund: 'RF-82',
    focus: 'anything'
  });
});

test('registration emits only the read-only bridge contract and never calls read', async () => {
  let reads = 0;
  const capability = createDueCapability(merchantConfig({
    read: async () => { reads += 1; return { ...PROMISE }; }
  }));
  const actions = collector();
  registerDueCapability(actions, capability);
  assert.equal(reads, 0);
  assert.equal(actions.tools.length, 1);
  const [tool] = actions.tools;
  assert.deepEqual(Object.keys(tool).sort(), [
    'availability', 'callerOrigins', 'description', 'effect',
    'execute', 'inputSchema', 'name'
  ]);
  assert.equal(tool.name, 'read_promise');
  assert.equal(tool.effect, 'read');
  assert.equal(tool.availability, 'bridge');
  assert.deepEqual(tool.callerOrigins, ['http://127.0.0.1:4310']);
  assert.equal(tool.inputSchema, capability.inputSchema);
  assert.equal(tool.description, 'Look up a refund. Choose focus based on the question.');
});

test('execute validates requests and returns only the validated record plus focus', async () => {
  const merchant = createDueCapability(merchantConfig());
  assert.deepEqual(await merchant.execute({ order: 'R-104', focus: 'amount' }), {
    ...PROMISE,
    focus: 'amount'
  });
  const ledger = createDueCapability(ledgerConfig());
  assert.deepEqual(await ledger.execute({ refund: 'RF-82' }), {
    ...LEDGER,
    focus: 'summary'
  });
});

test('rejects malformed extra and cross-role records', async () => {
  const merchant = createDueCapability(merchantConfig());
  const ledger = createDueCapability(ledgerConfig());

  assert.throws(() => merchant.validateRecord({ ...PROMISE, paise: -1 }),
    hasCode('INVALID_AMOUNT'));
  assert.throws(() => merchant.validateRecord({ ...PROMISE, extra: true }),
    hasCode('INVALID_SHAPE'));
  assert.throws(() => ledger.validateRecord({ ...LEDGER, complete: false }),
    hasCode('INCOMPLETE_RECORD'));
  assert.throws(() => ledger.validateRecord({ ...LEDGER, extra: true }),
    hasCode('INVALID_SHAPE'));
  assert.throws(() => ledger.validateRecord({
    ...LEDGER,
    credits: [{ id: 'CR-1', paise: 50000, status: 'settled', currency: 'INR' }]
  }), hasCode('INVALID_SHAPE'));
  assert.throws(() => merchant.validateRecord(LEDGER), hasCode('INVALID_SHAPE'));
  assert.throws(() => ledger.validateRecord(PROMISE), hasCode('INVALID_SHAPE'));

  const mismatchedMerchant = createDueCapability(merchantConfig({
    read: async () => ({ ...PROMISE, order: 'R-999' })
  }));
  await assert.rejects(() => mismatchedMerchant.execute({ order: 'R-104' }),
    hasCode('READ_MISMATCH'));
  const mismatchedLedger = createDueCapability(ledgerConfig({
    read: async () => ({ ...LEDGER, refund: 'RF-99' })
  }));
  await assert.rejects(() => mismatchedLedger.execute({ refund: 'RF-82' }),
    hasCode('READ_MISMATCH'));
});

test('rejects malformed extra or mismatched read inputs', async () => {
  const merchant = createDueCapability(merchantConfig());
  const ledger = createDueCapability(ledgerConfig());

  assert.throws(() => merchant.validateRequest({}), hasCode('INVALID_REQUEST'));
  assert.throws(() => merchant.validateRequest({ order: 'R-104', extra: true }),
    hasCode('INVALID_REQUEST'));
  assert.throws(() => merchant.validateRequest({ order: 'R-104', focus: 'other' }),
    hasCode('INVALID_REQUEST'));
  assert.throws(() => merchant.validateRequest({ order: ' ' }),
    hasCode('INVALID_REQUEST'));
  assert.throws(() => ledger.validateRequest({ refund: 'RF-82', order: 'R-104' }),
    hasCode('INVALID_REQUEST'));
  assert.throws(() => ledger.validateRequest({ refund: 82 }),
    hasCode('INVALID_REQUEST'));
  assert.throws(() => ledger.validateRequest(null), hasCode('INVALID_REQUEST'));
  await assert.rejects(() => merchant.execute({ order: 'R-104', extra: true }),
    hasCode('INVALID_REQUEST'));
});

test('requires caller origins and validates exact origin, network and config shapes', () => {
  assert.throws(() => createDueCapability(merchantConfig({ callerOrigins: undefined })),
    hasCode('INVALID_CONFIG', /callerOrigins/));
  assert.throws(() => createDueCapability(merchantConfig({ callerOrigins: [] })),
    hasCode('INVALID_CONFIG', /callerOrigins/));
  assert.throws(() => createDueCapability(merchantConfig({ callerOrigins: 'http://127.0.0.1:4310' })),
    hasCode('INVALID_CONFIG', /callerOrigins/));
  assert.throws(() => createDueCapability(merchantConfig({
    callerOrigins: ['http://127.0.0.1:4310', 'http://127.0.0.1:4310']
  })), hasCode('INVALID_CONFIG', /callerOrigins/));
  assert.throws(() => createDueCapability(merchantConfig({
    callerOrigins: ['http://user:pass@127.0.0.1:4310']
  })), hasCode('INVALID_CONFIG', /callerOrigins/));
  assert.throws(() => createDueCapability(merchantConfig({
    callerOrigins: ['http://127.0.0.1:4310/path']
  })), hasCode('INVALID_CONFIG', /callerOrigins/));
  assert.throws(() => createDueCapability(merchantConfig({
    network: { url: 'http://127.0.0.1:4311/juniper', label: ' ' }
  })), hasCode('INVALID_CONFIG', /network/));
  assert.throws(() => createDueCapability(merchantConfig({
    network: { url: 'http://127.0.0.1:4311/juniper?x=1', label: 'Juniper Supply' }
  })), hasCode('INVALID_CONFIG', /network/));
  assert.throws(() => createDueCapability(merchantConfig({
    network: { url: 'http://127.0.0.1:4311/juniper', label: 'Juniper Supply', extra: 1 }
  })), hasCode('INVALID_CONFIG', /network/));
  assert.throws(() => createDueCapability(merchantConfig({ role: 'bank' })),
    hasCode('INVALID_CONFIG', /role/));
  assert.throws(() => createDueCapability(merchantConfig({ read: 'nope' })),
    hasCode('INVALID_CONFIG', /read/));
  assert.throws(() => createDueCapability(merchantConfig({ autoApprove: true })),
    hasCode('INVALID_CONFIG', /fields/));
  assert.throws(() => createDueCapability(merchantConfig({ fetch: () => {} })),
    hasCode('INVALID_CONFIG', /fields/));

  const actions = collector();
  assert.throws(() => registerDueCapability(actions, { role: 'merchant' }),
    hasCode('INVALID_CONFIG', /capability/));
  assert.throws(() => registerDueCapability({}, createDueCapability(merchantConfig())),
    hasCode('INVALID_CONFIG', /register/));
  assert.equal(actions.tools.length, 0);
});
