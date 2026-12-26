import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EvidenceError,
  EVIDENCE_FORMAT,
  EVIDENCE_VERSION,
  EVIDENCE_LIMITS,
  validateObservedAt,
  validatePromiseRecord,
  validateLedgerRecord,
  validateEvidenceFacts,
  recomputeComparison,
  createProposal,
  validateProposal,
  createEvidenceCollection,
  validateEvidenceCollection,
  createConsentEvent,
  createReadEvent,
  appendEvidenceEvent,
  recordConsent,
  recordRead,
  createSnapshot,
  validateSnapshot,
  snapshotChanged,
  assertSnapshotUnchanged,
  describeSnapshotChange,
  createEvidenceReport,
  recomputeEvidenceReport,
  serializeEvidenceReport,
  parseEvidenceReport
} from '../shared/evidence.js';

const STORE = 'http://127.0.0.1:4311';
const LEDGER = 'http://127.0.0.1:4312';
const SCOPE = 'demo-session-1';

const T0 = '2026-12-26T10:00:00.000Z';
const T1 = '2026-12-26T10:00:01.000Z';
const T2 = '2026-12-26T10:00:02.000Z';
const T3 = '2026-12-26T10:00:03.000Z';
const T4 = '2026-12-26T10:00:04.000Z';

const promise = {
  order: 'R-104',
  refund: 'RF-82',
  paise: 499900,
  currency: 'INR',
  destination: 'card-4242',
  dueISO: '2026-12-17'
};

const ledger = {
  refund: 'RF-82',
  currency: 'INR',
  destination: 'card-4242',
  asOf: '2026-12-19',
  complete: true,
  credits: [{id: 'C-17', paise: 349900, status: 'settled'}]
};

const TOLERANT_EXTRA = {
  email: 'sample@example.invalid',
  apiKey: 'should-not-leave',
  authorization: 'should-not-leave',
  token: 'should-not-leave',
  focus: 'amount',
  ticket: {id: 'JS-1', status: 'Open'}
};

const clone = value => JSON.parse(JSON.stringify(value));

function throwsCode(fn, code) {
  assert.throws(fn, error => {
    assert.ok(error instanceof EvidenceError, `expected EvidenceError, got ${error}`);
    assert.equal(error.code, code);
    return true;
  });
}

function promiseRequest(order = promise.order) {
  return {action: 'read_promise', order};
}

function creditsRequest(refund = promise.refund) {
  return {action: 'read_credits', refund};
}

function startCollection(scope = SCOPE) {
  return createEvidenceCollection(scope);
}

function consentInput(overrides = {}) {
  return {
    observedAt: T0,
    actor: 'user',
    origin: STORE,
    request: promiseRequest(),
    decision: 'allowed',
    ...overrides
  };
}

function creditConsentInput(overrides = {}) {
  return {
    observedAt: T2,
    actor: 'user',
    origin: LEDGER,
    request: creditsRequest(),
    decision: 'allowed',
    ...overrides
  };
}

function readInput(overrides = {}) {
  return {
    observedAt: T1,
    actor: 'agent',
    origin: STORE,
    request: promiseRequest(),
    outcome: 'succeeded',
    result: promise,
    ...overrides
  };
}

function creditReadInput(overrides = {}) {
  return {
    observedAt: T3,
    actor: 'agent',
    origin: LEDGER,
    request: creditsRequest(),
    outcome: 'succeeded',
    result: ledger,
    ...overrides
  };
}

function flowCollection({
  scope = SCOPE,
  promiseRecord = promise,
  ledgerRecord = ledger
} = {}) {
  let collection = startCollection(scope);
  collection = recordConsent(collection, consentInput({
    request: promiseRequest(promiseRecord.order)
  }));
  collection = recordRead(collection, readInput({
    request: promiseRequest(promiseRecord.order),
    result: promiseRecord
  }));
  collection = recordConsent(collection, creditConsentInput({
    request: creditsRequest(ledgerRecord.refund)
  }));
  collection = recordRead(collection, creditReadInput({
    request: creditsRequest(ledgerRecord.refund),
    result: ledgerRecord
  }));
  return collection;
}

function proposalInput(overrides = {}) {
  return {
    scope: SCOPE,
    observedAt: T4,
    actor: 'agent',
    origin: STORE,
    action: 'submit_support_request',
    order: promise.order,
    refund: promise.refund,
    message: '  Please trace the missing ₹1,500 for RF-82.  ',
    ...overrides
  };
}

test('observation timestamps are canonical UTC with bounded time', () => {
  assert.equal(validateObservedAt(T0), T0);
  for (const bad of [
    '2026-12-26 10:00:00',
    '2026-12-26T10:00:00Z',
    '2026-12-26T10:00:00.000+00:00',
    '2026-02-30T10:00:00.000Z',
    '2026-12-26T24:00:00.000Z',
    '1999-12-31T23:59:59.999Z',
    '2101-01-01T00:00:00.000Z',
    '',
    null
  ]) {
    assert.throws(() => validateObservedAt(bad), EvidenceError);
  }
});

test('promise records are validated, allowlisted and frozen', () => {
  const clean = validatePromiseRecord({
    ...promise,
    ...TOLERANT_EXTRA
  });
  assert.deepEqual(clean, promise);
  assert.equal(Object.isFrozen(clean), true);
  for (const field of Object.keys(TOLERANT_EXTRA)) {
    assert.equal(field in clean, false);
  }
  assert.equal(Object.isFrozen(clean), true);
  assert.throws(() => {
    clean.paise = 1;
  }, TypeError);
});

test('promise validation fails closed on bad shape, ids, time, amounts and destination', () => {
  const invalid = [
    null,
    [],
    {},
    {...promise, order: 'r-104'},
    {...promise, order: 'R104'},
    {...promise, refund: '82'},
    {...promise, refund: 'RF-82\n'},
    {...promise, paise: 0},
    {...promise, paise: -1},
    {...promise, paise: 1.5},
    {...promise, paise: '499900'},
    {...promise, paise: EVIDENCE_LIMITS.maxPaise + 1},
    {...promise, currency: 'USD'},
    {...promise, dueISO: '2026-02-30'},
    {...promise, dueISO: '2026-12-17T00:00:00.000Z'},
    {...promise, destination: 'user@example.com'},
    {...promise, destination: 'card 4242'},
    {...promise, destination: 'card-4242\n'},
    {...promise, destination: 'c' + 'x'.repeat(40)}
  ];
  for (const value of invalid) {
    assert.throws(() => validatePromiseRecord(value), EvidenceError);
  }
});

test('ledger records are validated, deduplicated, sorted and allowlisted', () => {
  const raw = {
    ...ledger,
    asOf: '2026-12-20',
    ...TOLERANT_EXTRA,
    credits: [
      {id: 'C-18', paise: 150000, status: 'settled', apiKey: 'should-not-leave'},
      {...ledger.credits[0], refund: 'RF-82', currency: 'INR', destination: 'card-4242'},
      {...ledger.credits[0]}
    ]
  };
  const clean = validateLedgerRecord(raw);
  assert.deepEqual(clean, {
    refund: 'RF-82',
    currency: 'INR',
    destination: 'card-4242',
    asOf: '2026-12-20',
    complete: true,
    credits: [
      {id: 'C-17', paise: 349900, status: 'settled'},
      {id: 'C-18', paise: 150000, status: 'settled'}
    ]
  });
  assert.equal('focus' in clean, false);
  assert.equal('token' in clean, false);
  assert.equal('apiKey' in clean.credits[1], false);
  assert.equal(Object.isFrozen(clean), true);
  assert.equal(Object.isFrozen(clean.credits), true);
  assert.equal(Object.isFrozen(clean.credits[0]), true);

  const empty = validateLedgerRecord({...ledger, credits: []});
  assert.deepEqual(empty.credits, []);
});

test('ledger validation rejects incomplete, inconsistent, conflicting and oversized data', () => {
  const invalid = [
    null,
    [],
    {...ledger, complete: false},
    {...ledger, complete: 'true'},
    {...ledger, currency: 'USD'},
    {...ledger, asOf: '2026-13-01'},
    {...ledger, refund: '82'},
    {...ledger, destination: 'user@example.com'},
    {...ledger, credits: 'nope'},
    {...ledger, credits: [{id: 'C-17', paise: 0, status: 'settled'}]},
    {...ledger, credits: [{id: 'C-17', paise: 349900, status: 'posted'}]},
    {...ledger, credits: [
      {id: 'C-17', paise: 349900, status: 'settled'},
      {id: 'C-17', paise: 349901, status: 'settled'}
    ]},
    {...ledger, credits: [
      {id: 'C-17', paise: 349900, status: 'settled'},
      {id: 'C-17', paise: 349900, status: 'pending'}
    ]},
    {...ledger, credits: [
      {id: 'C-17', paise: 349900, status: 'settled', refund: 'RF-99'}
    ]},
    {...ledger, credits: [
      {id: 'C-17', paise: 349900, status: 'settled', currency: 'USD'}
    ]},
    {...ledger, credits: [
      {id: 'C-17', paise: 349900, status: 'settled', destination: 'card-0000'}
    ]},
    {...ledger, credits: Array.from(
      {length: EVIDENCE_LIMITS.maxCredits + 1},
      (_, index) => ({id: `C-${index + 1}`, paise: 1, status: 'settled'})
    )}
  ];
  for (const value of invalid) {
    assert.throws(() => validateLedgerRecord(value), EvidenceError);
  }
});

test('facts are cross-checked and recalculated in integer paise', () => {
  const checked = validateEvidenceFacts({
    promise: {...promise, ...TOLERANT_EXTRA},
    ledger: {...ledger, ...TOLERANT_EXTRA}
  });
  const expectedComparison = {
    settled: 349900,
    pending: 0,
    gap: 150000,
    overdue: true,
    title: '₹1,500 missing',
    credits: [{id: 'C-17', paise: 349900, status: 'settled'}]
  };
  assert.deepEqual(checked.comparison, expectedComparison);
  assert.deepEqual(recomputeComparison({promise, ledger}), expectedComparison);
  assert.equal(Object.isFrozen(checked), true);
  assert.equal(Object.isFrozen(checked.promise), true);
  assert.equal(Object.isFrozen(checked.ledger), true);
  assert.equal(Object.isFrozen(checked.comparison), true);

  const serialized = JSON.stringify(checked);
  for (const leaked of ['should-not-leave', 'apiKey', 'email', 'authorization', 'ticket']) {
    assert.equal(serialized.includes(leaked), false);
  }

  const pending = recomputeComparison({
    promise,
    ledger: {...ledger, credits: [
      ...ledger.credits,
      {id: 'C-18', paise: 150000, status: 'pending'}
    ]}
  });
  assert.equal(pending.gap, 0);
  assert.equal(pending.pending, 150000);
  assert.equal(pending.title, '₹1,500 pending');

  const full = recomputeComparison({
    promise,
    ledger: {...ledger, credits: [
      ...ledger.credits,
      {id: 'C-18', paise: 150000, status: 'settled'}
    ]}
  });
  assert.equal(full.gap, 0);
  assert.equal(full.pending, 0);
  assert.equal(full.settled, 499900);
  assert.equal(full.title, 'Refund received in full');

  const beforeDue = recomputeComparison({
    promise: {...promise, dueISO: '2026-12-25'},
    ledger: {...ledger, asOf: '2026-12-19'}
  });
  assert.equal(beforeDue.overdue, false);
  assert.equal(beforeDue.gap, 150000);
  assert.equal(beforeDue.title, '₹1,500 still due');
});

test('facts fail closed on mismatched or inconsistent source records', () => {
  const invalid = [
    {promise, ledger: {...ledger, refund: 'RF-99'}},
    {promise, ledger: {...ledger, currency: 'USD'}},
    {promise, ledger: {...ledger, destination: 'card-9999'}},
    {promise, ledger: {...ledger, complete: false}},
    {promise, ledger: {...ledger, credits: [{id: 'C-17', paise: 500000, status: 'settled'}]}},
    {promise: {...promise, paise: 100}, ledger},
    {promise, ledger: {refund: 'RF-82'}},
    {}
  ];
  for (const value of invalid) {
    assert.throws(() => validateEvidenceFacts(value), EvidenceError);
  }
});

test('proposal is sanitized, bounded and can never mark itself accepted', () => {
  const proposal = createProposal(proposalInput());
  assert.deepEqual(proposal, {
    kind: 'proposal',
    scope: SCOPE,
    observedAt: T4,
    actor: 'agent',
    origin: STORE,
    action: 'submit_support_request',
    order: 'R-104',
    refund: 'RF-82',
    message: 'Please trace the missing ₹1,500 for RF-82.',
    accepted: false
  });
  assert.equal(Object.isFrozen(proposal), true);
  assert.deepEqual(validateProposal(proposal), proposal);

  const noMessage = createProposal(proposalInput({message: undefined}));
  assert.equal(noMessage.message, null);

  assert.throws(() => createProposal({...proposalInput(), apiKey: 'should-not-leave'}), EvidenceError);
  assert.throws(() => createProposal({...proposalInput(), actor: 'user@example.com'}), EvidenceError);
  assert.throws(() => createProposal({...proposalInput(), action: 'move_money'}), EvidenceError);
  assert.throws(() => createProposal({...proposalInput(), message: '   '}), EvidenceError);
  assert.throws(() => createProposal({...proposalInput(), message: 'bad\u0000text'}), EvidenceError);
  assert.throws(() => createProposal({...proposalInput(), message: 'x'.repeat(EVIDENCE_LIMITS.maxMessage + 1)}), EvidenceError);
  assert.throws(() => createProposal({...proposalInput(), observedAt: '2026-12-26 10:00:00'}), EvidenceError);
  assert.throws(() => createProposal({...proposalInput(), origin: 'https://user:pass@example.com'}), EvidenceError);

  throwsCode(() => validateProposal({...proposal, accepted: true}), 'PROPOSAL_NOT_ACCEPTED');
  assert.throws(() => validateProposal({...proposal, kind: 'verdict'}), EvidenceError);
  assert.throws(() => validateProposal({...proposal, apiKey: 'should-not-leave'}), EvidenceError);
});

test('scoped execution events collect only supplied actual outcomes', () => {
  const empty = createEvidenceCollection(SCOPE);
  assert.deepEqual(empty, {version: 1, scope: SCOPE, events: []});
  assert.equal(Object.isFrozen(empty), true);
  assert.equal(Object.isFrozen(empty.events), true);

  const first = recordConsent(empty, consentInput());
  assert.equal(empty.events.length, 0);
  assert.equal(first.events.length, 1);
  assert.equal(Object.isFrozen(first), true);
  assert.equal(Object.isFrozen(first.events), true);
  assert.equal(Object.isFrozen(first.events[0]), true);
  assert.deepEqual(first.events[0], {
    kind: 'consent',
    scope: SCOPE,
    observedAt: T0,
    actor: 'user',
    origin: STORE,
    request: {action: 'read_promise', order: 'R-104'},
    decision: 'allowed'
  });
  assert.deepEqual(validateEvidenceCollection(first), first);

  const flow = flowCollection();
  assert.equal(flow.events.length, 4);
  assert.deepEqual(flow.events[1].sourceRecordIds, {order: 'R-104', refund: 'RF-82'});
  assert.deepEqual(flow.events[3].sourceRecordIds, {refund: 'RF-82', creditIds: ['C-17']});
  assert.equal(flow.events[1].observedAt, T1);
  assert.equal(flow.events[3].observedAt, T3);
  assert.equal(Object.isFrozen(flow.events[1].sourceRecordIds), true);
  assert.equal(Object.isFrozen(flow.events[3].sourceRecordIds.creditIds), true);

  const secretFlow = flowCollection({
    promiseRecord: {...promise, ...TOLERANT_EXTRA},
    ledgerRecord: {
      ...ledger,
      ...TOLERANT_EXTRA,
      credits: [
        ...ledger.credits,
        {id: 'C-18', paise: 150000, status: 'settled', apiKey: 'should-not-leave'}
      ]
    }
  });
  const serialized = JSON.stringify(secretFlow);
  assert.equal(serialized.includes('should-not-leave'), false);
  assert.equal(serialized.includes('349900'), false);
  assert.deepEqual(secretFlow.events[3].sourceRecordIds, {
    refund: 'RF-82',
    creditIds: ['C-17', 'C-18']
  });
});

test('denied or mismatched consent never authorizes a read event', () => {
  const empty = createEvidenceCollection(SCOPE);
  throwsCode(
    () => recordRead(empty, readInput({outcome: 'failed', result: undefined})),
    'CONSENT_REQUIRED'
  );

  let denied = recordConsent(empty, consentInput({decision: 'denied'}));
  throwsCode(
    () => recordRead(denied, readInput()),
    'CONSENT_REQUIRED'
  );
  throwsCode(
    () => recordRead(denied, readInput({outcome: 'unavailable', result: undefined})),
    'CONSENT_REQUIRED'
  );

  const allowed = recordConsent(empty, consentInput());
  throwsCode(
    () => recordRead(allowed, readInput({request: promiseRequest('R-999')})),
    'READ_MISMATCH'
  );
  throwsCode(
    () => recordRead(allowed, readInput({request: promiseRequest('R-999'), result: {...promise, order: 'R-999'}})),
    'CONSENT_REQUIRED'
  );
  throwsCode(
    () => recordRead(allowed, readInput({actor: 'user@example.com'})),
    'INVALID_ACTOR'
  );
  throwsCode(
    () => recordRead(allowed, readInput({origin: LEDGER})),
    'CONSENT_REQUIRED'
  );
  throwsCode(
    () => recordRead(allowed, readInput({
      request: creditsRequest(),
      origin: LEDGER,
      result: ledger
    })),
    'CONSENT_REQUIRED'
  );
});

test('failed reads keep actual outcomes, require fresh consent and never invent results', () => {
  let collection = recordConsent(startCollection(), consentInput());
  const failed = recordRead(collection, readInput({
    outcome: 'failed',
    result: undefined
  }));
  assert.equal(failed.events[1].outcome, 'failed');
  assert.equal(failed.events[1].sourceRecordIds, null);

  throwsCode(() => recordRead(failed, readInput()), 'CONSENT_REQUIRED');
  throwsCode(
    () => recordConsent(collection, consentInput({simulated: true})),
    'INVALID_SHAPE'
  );
  throwsCode(
    () => recordRead(collection, readInput({outcome: 'failed', result: promise})),
    'INVALID_SHAPE'
  );
  throwsCode(
    () => createReadEvent({
      scope: SCOPE,
      observedAt: T1,
      actor: 'agent',
      origin: STORE,
      request: promiseRequest(),
      outcome: 'simulated'
    }),
    'INVALID_EVENT'
  );
  throwsCode(
    () => createReadEvent({
      scope: SCOPE,
      observedAt: T1,
      actor: 'agent',
      origin: STORE,
      request: promiseRequest(),
      outcome: 'failed',
      simulated: true
    }),
    'INVALID_SHAPE'
  );

  collection = recordConsent(failed, consentInput({
    observedAt: T2,
    request: promiseRequest('R-104')
  }));
  collection = recordRead(collection, readInput({
    observedAt: T3,
    request: promiseRequest('R-104')
  }));
  assert.equal(collection.events.length, 4);
  assert.equal(collection.events[3].outcome, 'succeeded');
  assert.deepEqual(collection.events[3].sourceRecordIds, {order: 'R-104', refund: 'RF-82'});

  throwsCode(
    () => createReadEvent({
      scope: SCOPE,
      observedAt: T1,
      actor: 'agent',
      origin: STORE,
      request: promiseRequest('R-999'),
      outcome: 'succeeded',
      result: promise
    }),
    'READ_MISMATCH'
  );
  throwsCode(
    () => createReadEvent({
      scope: SCOPE,
      observedAt: T1,
      actor: 'agent',
      origin: LEDGER,
      request: creditsRequest('RF-99'),
      outcome: 'succeeded',
      result: ledger
    }),
    'READ_MISMATCH'
  );
});

test('collections reject cross-scope events, backward time and malformed imports', () => {
  const empty = createEvidenceCollection(SCOPE);
  const foreign = createConsentEvent({
    scope: 'other-session',
    ...consentInput()
  });
  throwsCode(() => appendEvidenceEvent(empty, foreign), 'SCOPE_MISMATCH');
  throwsCode(
    () => recordConsent(empty, consentInput({scope: 'other-session'})),
    'SCOPE_MISMATCH'
  );
  throwsCode(
    () => validateEvidenceCollection({version: 1, scope: SCOPE, events: [foreign]}),
    'SCOPE_MISMATCH'
  );

  const first = recordConsent(empty, consentInput({observedAt: T1}));
  throwsCode(
    () => recordConsent(first, consentInput({observedAt: T0, decision: 'denied'})),
    'TIME_ORDER'
  );
  const sameTime = recordConsent(first, consentInput({
    observedAt: T1,
    request: promiseRequest('R-104'),
    decision: 'allowed'
  }));
  assert.equal(sameTime.events.length, 2);

  const consent = createConsentEvent({
    scope: SCOPE,
    ...consentInput({decision: 'denied'})
  });
  const tooMany = Array.from({length: EVIDENCE_LIMITS.maxEvents + 1}, () => consent);
  throwsCode(
    () => validateEvidenceCollection({version: 1, scope: SCOPE, events: tooMany}),
    'LIMIT_EXCEEDED'
  );
  throwsCode(
    () => validateEvidenceCollection({version: 2, scope: SCOPE, events: []}),
    'UNSUPPORTED_VERSION'
  );
  throwsCode(
    () => validateEvidenceCollection({version: 1, scope: SCOPE, events: 'nope'}),
    'INVALID_SHAPE'
  );
  throwsCode(
    () => validateEvidenceCollection({
      version: 1,
      scope: SCOPE,
      events: [{...consent, simulated: true}]
    }),
    'INVALID_SHAPE'
  );
  throwsCode(
    () => recordConsent(empty, {...consentInput(), scope: 42}),
    'INVALID_SCOPE'
  );

  const allowedConsent = createConsentEvent({
    scope: SCOPE,
    ...consentInput()
  });
  const goodRead = createReadEvent({
    scope: SCOPE,
    ...readInput()
  });
  const ledgerRead = createReadEvent({
    scope: SCOPE,
    observedAt: T1,
    actor: 'agent',
    origin: LEDGER,
    request: creditsRequest(),
    outcome: 'succeeded',
    result: ledger
  });
  throwsCode(
    () => validateEvidenceCollection({
      version: 1,
      scope: SCOPE,
      events: [
        {...allowedConsent, decision: 'denied'},
        goodRead
      ]
    }),
    'CONSENT_REQUIRED'
  );
  throwsCode(
    () => validateEvidenceCollection({
      version: 1,
      scope: SCOPE,
      events: [allowedConsent, ledgerRead]
    }),
    'CONSENT_REQUIRED'
  );
});

test('snapshots detect changed records, reject tampering and show changed fields only', () => {
  const snapshot = createSnapshot({
    promise: {...promise, ...TOLERANT_EXTRA},
    ledger: {...ledger, ...TOLERANT_EXTRA}
  });
  assert.equal(snapshot.version, 1);
  assert.equal(typeof snapshot.canonical, 'string');
  assert.deepEqual(snapshot.promise, promise);
  assert.deepEqual(snapshot.ledger, {
    ...ledger,
    credits: [{id: 'C-17', paise: 349900, status: 'settled'}]
  });
  assert.equal(Object.isFrozen(snapshot), true);

  const same = createSnapshot({promise, ledger});
  assert.equal(snapshotChanged(snapshot, same), false);
  assert.equal(assertSnapshotUnchanged(snapshot, same), true);
  assert.deepEqual(describeSnapshotChange(snapshot, same), {
    changed: false,
    sources: [],
    fields: []
  });

  const duplicateSame = createSnapshot({
    promise,
    ledger: {
      ...ledger,
      credits: [
        {id: 'C-17', paise: 349900, status: 'settled'},
        {id: 'C-17', paise: 349900, status: 'settled'}
      ]
    }
  });
  assert.equal(snapshotChanged(snapshot, duplicateSame), false);

  const settled = createSnapshot({
    promise,
    ledger: {
      ...ledger,
      asOf: '2026-12-20',
      credits: [
        ...ledger.credits,
        {id: 'C-18', paise: 150000, status: 'settled'}
      ]
    }
  });
  assert.equal(snapshotChanged(snapshot, settled), true);
  throwsCode(() => assertSnapshotUnchanged(snapshot, settled), 'SNAPSHOT_CHANGED');

  const pending = createSnapshot({
    promise,
    ledger: {...ledger, credits: [{...ledger.credits[0], status: 'pending'}]}
  });
  assert.equal(snapshotChanged(snapshot, pending), true);
  assert.equal(snapshotChanged(snapshot, createSnapshot({
    promise,
    ledger: {...ledger, asOf: '2026-12-20'}
  })), true);

  const changed = createSnapshot({
    promise: {...promise, paise: 500000},
    ledger: {
      ...ledger,
      credits: [
        ...ledger.credits,
        {id: 'C-18', paise: 1, status: 'settled'}
      ]
    }
  });
  const diff = describeSnapshotChange(snapshot, changed);
  assert.deepEqual(diff, {
    changed: true,
    sources: ['promise', 'ledger'],
    fields: [
      {source: 'promise', field: 'paise'},
      {source: 'ledger', field: 'credits'}
    ]
  });
  assert.equal(JSON.stringify(diff).includes('500000'), false);
  assert.equal(Object.isFrozen(diff), true);
  assert.equal(Object.isFrozen(diff.fields), true);

  const badCanonical = clone(snapshot);
  badCanonical.canonical += 'x';
  throwsCode(() => snapshotChanged(snapshot, badCanonical), 'SNAPSHOT_TAMPERED');

  const extraTop = clone(snapshot);
  extraTop.apiKey = 'should-not-leave';
  throwsCode(() => validateSnapshot(extraTop), 'INVALID_SHAPE');

  const extraRecord = clone(snapshot);
  extraRecord.promise.email = 'sample@example.invalid';
  throwsCode(() => validateSnapshot(extraRecord), 'INVALID_SHAPE');

  assert.throws(
    () => createSnapshot({promise, ledger: {...ledger, destination: 'card-9999'}}),
    EvidenceError
  );
});

test('evidence report is portable, deterministic and strips non-allowlisted data', () => {
  const dirtyPromise = {...promise, ...TOLERANT_EXTRA};
  const dirtyLedger = {
    ...ledger,
    ...TOLERANT_EXTRA,
    credits: [...ledger.credits, {id: 'C-17', paise: 349900, status: 'settled', apiKey: 'should-not-leave'}]
  };
  const collection = flowCollection({promiseRecord: dirtyPromise, ledgerRecord: dirtyLedger});
  const proposal = createProposal(proposalInput());
  const report = createEvidenceReport({
    collection,
    promise: dirtyPromise,
    ledger: dirtyLedger,
    proposal
  });

  assert.equal(report.format, EVIDENCE_FORMAT);
  assert.equal(report.version, EVIDENCE_VERSION);
  assert.equal(report.scope, SCOPE);
  assert.equal(report.events.length, 4);
  assert.deepEqual(report.facts, {
    promise: validatePromiseRecord(promise),
    ledger: validateLedgerRecord(ledger)
  });
  assert.equal(report.comparison.gap, 150000);
  assert.equal(report.comparison.settled, 349900);
  assert.equal(report.proposal.accepted, false);
  assert.equal(report.verdict.accepted, true);
  assert.equal(report.verdict.basis, 'recomputed_from_included_facts');
  assert.equal(report.verdict.title, '₹1,500 missing');
  assert.equal(report.verdict.gap, 150000);
  assert.equal(Object.isFrozen(report), true);
  assert.equal(Object.isFrozen(report.facts), true);
  assert.equal(Object.isFrozen(report.comparison), true);
  assert.equal(Object.isFrozen(report.verdict), true);

  const json = serializeEvidenceReport(report);
  assert.equal(typeof json, 'string');
  assert.equal(serializeEvidenceReport(report), json);
  assert.deepEqual(JSON.parse(json), report);
  for (const leaked of [
    'should-not-leave',
    'apiKey',
    'authorization',
    'email',
    'token',
    'proof',
    'signature'
  ]) {
    assert.equal(json.includes(leaked), false, `report leaked ${leaked}`);
  }

  const parsed = parseEvidenceReport(json);
  assert.deepEqual(parsed, report);
  assert.equal(Object.isFrozen(parsed), true);
  assert.deepEqual(recomputeEvidenceReport(JSON.parse(json)), report);

  const noProposal = createEvidenceReport({collection, promise, ledger});
  assert.equal(noProposal.proposal, null);
  assert.equal(parseEvidenceReport(serializeEvidenceReport(noProposal)).proposal, null);

  const otherProposal = createProposal(proposalInput({message: 'A different proposed wording.'}));
  const otherReport = createEvidenceReport({
    collection,
    promise,
    ledger,
    proposal: otherProposal
  });
  assert.deepEqual(otherReport.comparison, report.comparison);
  assert.deepEqual(otherReport.verdict, report.verdict);
  assert.notEqual(otherReport.proposal.message, report.proposal.message);
});

test('independent recomputation rejects tampered or mismatched evidence reports', () => {
  const collection = flowCollection();
  const report = createEvidenceReport({
    collection,
    promise,
    ledger,
    proposal: createProposal(proposalInput())
  });
  const base = JSON.parse(serializeEvidenceReport(report));

  const tamper = (mutate, code) => {
    const value = clone(base);
    mutate(value);
    throwsCode(() => recomputeEvidenceReport(value), code);
  };

  tamper(value => {
    value.comparison.gap = 0;
  }, 'COMPARISON_MISMATCH');
  tamper(value => {
    value.comparison.title = 'Refund received in full';
  }, 'COMPARISON_MISMATCH');
  tamper(value => {
    value.comparison.gap = 0;
    value.comparison.title = 'Refund received in full';
    value.verdict.gap = 0;
    value.verdict.title = 'Refund received in full';
  }, 'COMPARISON_MISMATCH');
  tamper(value => {
    value.verdict.accepted = false;
  }, 'VERDICT_MISMATCH');
  tamper(value => {
    value.verdict.gap = 0;
  }, 'VERDICT_MISMATCH');
  tamper(value => {
    value.facts.promise.paise = 500000;
  }, 'COMPARISON_MISMATCH');
  tamper(value => {
    value.facts.promise.destination = 'card-9999';
  }, 'INCONSISTENT_FACTS');
  tamper(value => {
    value.facts.ledger.credits[0].paise = 1;
  }, 'COMPARISON_MISMATCH');
  tamper(value => {
    value.facts.extra = 'unexpected';
  }, 'INVALID_SHAPE');
  tamper(value => {
    value.facts.promise.apiKey = 'should-not-leave';
  }, 'INVALID_SHAPE');
  tamper(value => {
    value.events[3].sourceRecordIds.creditIds = ['C-99'];
  }, 'SOURCE_RECORD_MISMATCH');
  tamper(value => {
    value.events[3].observedAt = '2026-12-26T09:00:00.000Z';
  }, 'TIME_ORDER');
  tamper(value => {
    value.events[2].decision = 'denied';
  }, 'CONSENT_REQUIRED');
  tamper(value => {
    value.events[3].simulated = true;
  }, 'INVALID_SHAPE');
  tamper(value => {
    value.events = [];
  }, 'EVIDENCE_MISSING');
  tamper(value => {
    value.events[1].outcome = 'failed';
    value.events[1].sourceRecordIds = null;
  }, 'EVIDENCE_MISSING');
  tamper(value => {
    value.proposal.accepted = true;
  }, 'PROPOSAL_NOT_ACCEPTED');
  tamper(value => {
    value.proposal.scope = 'other-session';
  }, 'SCOPE_MISMATCH');
  tamper(value => {
    value.proposal.order = 'R-999';
  }, 'PROPOSAL_MISMATCH');
  tamper(value => {
    value.extra = 'unexpected';
  }, 'INVALID_SHAPE');
  tamper(value => {
    value.format = 'other-format';
  }, 'INVALID_FORMAT');
  tamper(value => {
    value.version = 2;
  }, 'UNSUPPORTED_VERSION');

  const disputed = clone(base);
  disputed.comparison.gap = 0;
  throwsCode(() => serializeEvidenceReport(disputed), 'COMPARISON_MISMATCH');
});

test('report creation fails closed without matching successful read evidence', () => {
  let partial = startCollection();
  partial = recordConsent(partial, consentInput());
  partial = recordRead(partial, readInput());
  throwsCode(
    () => createEvidenceReport({collection: partial, promise, ledger}),
    'EVIDENCE_MISSING'
  );

  const ledgerWithNewCredit = {
    ...ledger,
    credits: [
      ...ledger.credits,
      {id: 'C-18', paise: 150000, status: 'settled'}
    ]
  };
  throwsCode(
    () => createEvidenceReport({
      collection: flowCollection(),
      promise,
      ledger: ledgerWithNewCredit
    }),
    'SOURCE_RECORD_MISMATCH'
  );

  throwsCode(
    () => createEvidenceReport({
      collection: flowCollection(),
      promise,
      ledger,
      proposal: createProposal(proposalInput({scope: 'other-session'}))
    }),
    'SCOPE_MISMATCH'
  );
  throwsCode(
    () => createEvidenceReport({
      collection: flowCollection(),
      promise,
      ledger,
      proposal: createProposal(proposalInput({order: 'R-999'}))
    }),
    'PROPOSAL_MISMATCH'
  );
  throwsCode(
    () => createEvidenceReport({
      collection: flowCollection(),
      promise,
      ledger,
      apiKey: 'should-not-leave'
    }),
    'INVALID_SHAPE'
  );
});

test('portable report parsing validates JSON, shape and size limits', () => {
  throwsCode(() => parseEvidenceReport(123), 'INVALID_SHAPE');
  throwsCode(() => parseEvidenceReport('{'), 'INVALID_JSON');
  throwsCode(() => parseEvidenceReport(''), 'INVALID_JSON');
  throwsCode(() => parseEvidenceReport('[]'), 'INVALID_SHAPE');
  throwsCode(
    () => parseEvidenceReport(' '.repeat(EVIDENCE_LIMITS.maxReportBytes + 1)),
    'LIMIT_EXCEEDED'
  );
  const frozenCollection = validateEvidenceCollection({version: 1, scope: SCOPE, events: []});
  assert.throws(() => {
    frozenCollection.scope = 'x';
  }, TypeError);
});
