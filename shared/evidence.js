import {compare, dateOK, totals} from './reconcile.js';

export const EVIDENCE_FORMAT = 'due-refund-evidence';
export const EVIDENCE_VERSION = 1;

export const EVIDENCE_LIMITS = Object.freeze({
  maxEvents: 64,
  maxCredits: 100,
  maxPaise: 1_000_000_000_000,
  maxMessage: 900,
  maxScopeLength: 64,
  maxIdLength: 21,
  maxActorLength: 32,
  minOriginLength: 8,
  maxOriginLength: 128,
  maxDestinationLength: 32,
  maxReportBytes: 200_000,
  minObservedYear: 2000,
  maxObservedYear: 2100
});

export class EvidenceError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'EvidenceError';
    this.code = code;
  }
}

function fail(code, message) {
  throw new EvidenceError(code, message);
}

const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function asRecord(value, label) {
  if (!isPlainObject(value)) fail('INVALID_SHAPE', `${label} must be a plain object`);
  return value;
}

function own(value, key, label) {
  if (!hasOwn(value, key)) fail('INVALID_SHAPE', `${label} is missing ${key}`);
  return value[key];
}

function exactKeys(value, keys, label) {
  const actual = Object.keys(value);
  if (actual.length !== keys.length || keys.some(key => !hasOwn(value, key))) {
    fail('INVALID_SHAPE', `${label} has unexpected or missing fields`);
  }
}

function allowedKeys(value, keys, label) {
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) fail('INVALID_SHAPE', `${label} has an unexpected field`);
  }
}

function validId(value, label) {
  if (
    typeof value !== 'string' ||
    value.length > EVIDENCE_LIMITS.maxIdLength ||
    !/^[A-Z][A-Z0-9]{0,7}-[A-Z0-9]{1,12}$/.test(value)
  ) {
    fail('INVALID_ID', `${label} is invalid`);
  }
  return value;
}

function validScope(value) {
  if (
    typeof value !== 'string' ||
    value.length > EVIDENCE_LIMITS.maxScopeLength ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(value)
  ) {
    fail('INVALID_SCOPE', 'scope is invalid');
  }
  return value;
}

function validActor(value) {
  if (
    typeof value !== 'string' ||
    value.length > EVIDENCE_LIMITS.maxActorLength ||
    !/^[A-Za-z][A-Za-z0-9_.-]{0,31}$/.test(value)
  ) {
    fail('INVALID_ACTOR', 'actor is invalid');
  }
  return value;
}

function validOrigin(value) {
  if (
    typeof value !== 'string' ||
    value.length < EVIDENCE_LIMITS.minOriginLength ||
    value.length > EVIDENCE_LIMITS.maxOriginLength
  ) {
    fail('INVALID_ORIGIN', 'origin is invalid');
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    fail('INVALID_ORIGIN', 'origin is invalid');
  }
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.origin !== value ||
    url.username ||
    url.password
  ) {
    fail('INVALID_ORIGIN', 'origin is invalid');
  }
  return value;
}

function validTimestamp(value) {
  if (
    typeof value !== 'string' ||
    value.length !== 24 ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  ) {
    fail('INVALID_TIME', 'observedAt must be an ISO UTC timestamp with milliseconds');
  }
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) fail('INVALID_TIME', 'observedAt is invalid');
  let canonical;
  try {
    canonical = new Date(milliseconds).toISOString();
  } catch {
    fail('INVALID_TIME', 'observedAt is invalid');
  }
  if (canonical !== value) fail('INVALID_TIME', 'observedAt is invalid');
  const year = Number(value.slice(0, 4));
  if (year < EVIDENCE_LIMITS.minObservedYear || year > EVIDENCE_LIMITS.maxObservedYear) {
    fail('INVALID_TIME', 'observedAt is outside the supported range');
  }
  return value;
}

export function validateObservedAt(value) {
  return validTimestamp(value);
}

function validDateOnly(value, label) {
  if (typeof value !== 'string' || value.length !== 10 || !dateOK(value)) {
    fail('INVALID_DATE', `${label} is invalid`);
  }
  return value;
}

function validPaise(value, label) {
  if (
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > EVIDENCE_LIMITS.maxPaise
  ) {
    fail('INVALID_AMOUNT', `${label} is invalid`);
  }
  return value;
}

function validDestination(value) {
  if (
    typeof value !== 'string' ||
    value.length < 2 ||
    value.length > EVIDENCE_LIMITS.maxDestinationLength ||
    !/^[A-Za-z][A-Za-z0-9_-]*$/.test(value)
  ) {
    fail('INVALID_DESTINATION', 'destination is invalid');
  }
  return value;
}

function validMessage(value, label) {
  if (typeof value !== 'string') fail('INVALID_MESSAGE', `${label} is invalid`);
  const trimmed = value.trim();
  if (
    !trimmed ||
    trimmed.length > EVIDENCE_LIMITS.maxMessage ||
    /[\u0000-\u0008\u000b-\u001f\u007f]/.test(trimmed)
  ) {
    fail('INVALID_MESSAGE', `${label} is invalid`);
  }
  return trimmed;
}

function validRequest(value, label) {
  asRecord(value, label);
  const action = own(value, 'action', label);
  if (action === 'read_promise') {
    exactKeys(value, ['action', 'order'], label);
    return Object.freeze({
      action: 'read_promise',
      order: validId(own(value, 'order', label), `${label}.order`)
    });
  }
  if (action === 'read_credits') {
    exactKeys(value, ['action', 'refund'], label);
    return Object.freeze({
      action: 'read_credits',
      refund: validId(own(value, 'refund', label), `${label}.refund`)
    });
  }
  fail('INVALID_ACTION', `${label}.action is invalid`);
}

function sameRequest(left, right) {
  if (left.action !== right.action) return false;
  return left.action === 'read_promise'
    ? left.order === right.order
    : left.refund === right.refund;
}

const PROMISE_KEYS = ['order', 'refund', 'paise', 'currency', 'destination', 'dueISO'];
const LEDGER_KEYS = ['refund', 'currency', 'destination', 'asOf', 'complete', 'credits'];
const CREDIT_KEYS = ['id', 'paise', 'status'];

export function validatePromiseRecord(raw) {
  const value = asRecord(raw, 'promise');
  const order = validId(own(value, 'order', 'promise'), 'promise.order');
  const refund = validId(own(value, 'refund', 'promise'), 'promise.refund');
  const paise = validPaise(own(value, 'paise', 'promise'), 'promise.paise');
  if (own(value, 'currency', 'promise') !== 'INR') {
    fail('INVALID_CURRENCY', 'promise.currency is invalid');
  }
  const destination = validDestination(own(value, 'destination', 'promise'));
  const dueISO = validDateOnly(own(value, 'dueISO', 'promise'), 'promise.dueISO');
  return Object.freeze({
    order,
    refund,
    paise,
    currency: 'INR',
    destination,
    dueISO
  });
}

export function validateLedgerRecord(raw) {
  const value = asRecord(raw, 'ledger');
  const refund = validId(own(value, 'refund', 'ledger'), 'ledger.refund');
  if (own(value, 'currency', 'ledger') !== 'INR') {
    fail('INVALID_CURRENCY', 'ledger.currency is invalid');
  }
  const destination = validDestination(own(value, 'destination', 'ledger'));
  const asOf = validDateOnly(own(value, 'asOf', 'ledger'), 'ledger.asOf');
  if (own(value, 'complete', 'ledger') !== true) {
    fail('INCOMPLETE_RECORD', 'ledger record must be complete');
  }
  const rawCredits = own(value, 'credits', 'ledger');
  if (!Array.isArray(rawCredits)) fail('INVALID_SHAPE', 'ledger.credits must be an array');
  if (rawCredits.length > EVIDENCE_LIMITS.maxCredits) {
    fail('LIMIT_EXCEEDED', 'ledger has too many credits');
  }

  const rows = [];
  for (let index = 0; index < rawCredits.length; index += 1) {
    const item = asRecord(rawCredits[index], 'ledger credit');
    if (hasOwn(item, 'refund') && item.refund !== refund) {
      fail('LEDGER_MISMATCH', 'credit refund does not match ledger');
    }
    if (hasOwn(item, 'currency') && item.currency !== 'INR') {
      fail('LEDGER_MISMATCH', 'credit currency does not match ledger');
    }
    if (hasOwn(item, 'destination') && item.destination !== destination) {
      fail('LEDGER_MISMATCH', 'credit destination does not match ledger');
    }
    const id = validId(own(item, 'id', 'ledger credit'), 'ledger credit.id');
    const paise = validPaise(own(item, 'paise', 'ledger credit'), 'ledger credit.paise');
    const status = own(item, 'status', 'ledger credit');
    if (status !== 'settled' && status !== 'pending') {
      fail('INVALID_STATUS', 'ledger credit status is invalid');
    }
    rows.push(Object.freeze({id, paise, status}));
  }

  const candidate = {
    refund,
    currency: 'INR',
    destination,
    asOf,
    complete: true,
    credits: rows
  };
  let calculated;
  try {
    calculated = totals(candidate);
  } catch {
    fail('INCONSISTENT_RECORD', 'ledger credits are inconsistent');
  }
  const unique = calculated.rows.map(({id, paise, status}) =>
    Object.freeze({id, paise, status})
  );
  unique.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));

  let verified;
  try {
    verified = totals({...candidate, credits: unique});
  } catch {
    fail('INCONSISTENT_RECORD', 'ledger credits are inconsistent');
  }
  if (verified.settled !== calculated.settled || verified.pending !== calculated.pending) {
    fail('INCONSISTENT_RECORD', 'ledger totals changed after deduplication');
  }

  return Object.freeze({
    refund,
    currency: 'INR',
    destination,
    asOf,
    complete: true,
    credits: Object.freeze(unique)
  });
}

export function validateEvidenceFacts(raw) {
  const value = asRecord(raw, 'facts');
  const promise = validatePromiseRecord(own(value, 'promise', 'facts'));
  const ledger = validateLedgerRecord(own(value, 'ledger', 'facts'));
  let result;
  try {
    result = compare(promise, ledger);
  } catch {
    fail('INCONSISTENT_FACTS', 'refund records are incomplete or inconsistent');
  }
  const credits = Object.freeze(
    result.rows.map(({id, paise, status}) => Object.freeze({id, paise, status}))
  );
  const comparison = Object.freeze({
    settled: result.settled,
    pending: result.pending,
    gap: result.gap,
    overdue: result.overdue,
    title: result.title,
    credits
  });
  return Object.freeze({promise, ledger, comparison});
}

export function recomputeComparison(facts) {
  return validateEvidenceFacts(facts).comparison;
}

function validatePromiseStrict(raw) {
  const value = asRecord(raw, 'promise');
  exactKeys(value, PROMISE_KEYS, 'promise');
  return validatePromiseRecord(value);
}

function validateLedgerStrict(raw) {
  const value = asRecord(raw, 'ledger');
  exactKeys(value, LEDGER_KEYS, 'ledger');
  const credits = own(value, 'credits', 'ledger');
  if (!Array.isArray(credits)) fail('INVALID_SHAPE', 'ledger.credits must be an array');
  if (credits.length > EVIDENCE_LIMITS.maxCredits) {
    fail('LIMIT_EXCEEDED', 'ledger has too many credits');
  }
  for (let index = 0; index < credits.length; index += 1) {
    const row = asRecord(credits[index], 'ledger credit');
    exactKeys(row, CREDIT_KEYS, 'ledger credit');
  }
  return validateLedgerRecord(value);
}

function validateFactsStrict(raw) {
  const value = asRecord(raw, 'facts');
  exactKeys(value, ['promise', 'ledger'], 'facts');
  const promise = validatePromiseStrict(own(value, 'promise', 'facts'));
  const ledger = validateLedgerStrict(own(value, 'ledger', 'facts'));
  return validateEvidenceFacts({promise, ledger});
}

function strictSame(left, right) {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    for (let index = 0; index < left.length; index += 1) {
      if (!strictSame(left[index], right[index])) return false;
    }
    return true;
  }
  if (isPlainObject(left) && isPlainObject(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) return false;
    for (const key of rightKeys) {
      if (!hasOwn(left, key) || !strictSame(left[key], right[key])) return false;
    }
    return true;
  }
  return false;
}

const PROPOSAL_KEYS = [
  'kind',
  'scope',
  'observedAt',
  'actor',
  'origin',
  'action',
  'order',
  'refund',
  'message',
  'accepted'
];
const PROPOSAL_INPUT_KEYS = [
  'scope',
  'observedAt',
  'actor',
  'origin',
  'action',
  'order',
  'refund',
  'message'
];

function validProposalAction(value) {
  if (value !== 'submit_support_request') {
    fail('INVALID_ACTION', 'proposal action is invalid');
  }
  return value;
}

export function createProposal(input) {
  const value = asRecord(input, 'proposal input');
  allowedKeys(value, PROPOSAL_INPUT_KEYS, 'proposal input');
  for (const key of ['scope', 'observedAt', 'actor', 'origin', 'action', 'order', 'refund']) {
    if (!hasOwn(value, key)) fail('INVALID_SHAPE', `proposal input is missing ${key}`);
  }
  const scope = validScope(own(value, 'scope', 'proposal input'));
  const observedAt = validTimestamp(own(value, 'observedAt', 'proposal input'));
  const actor = validActor(own(value, 'actor', 'proposal input'));
  const origin = validOrigin(own(value, 'origin', 'proposal input'));
  const action = validProposalAction(own(value, 'action', 'proposal input'));
  const order = validId(own(value, 'order', 'proposal input'), 'proposal.order');
  const refund = validId(own(value, 'refund', 'proposal input'), 'proposal.refund');
  let message = null;
  if (hasOwn(value, 'message') && value.message !== undefined && value.message !== null) {
    message = validMessage(value.message, 'proposal.message');
  }
  return Object.freeze({
    kind: 'proposal',
    scope,
    observedAt,
    actor,
    origin,
    action,
    order,
    refund,
    message,
    accepted: false
  });
}

export function validateProposal(raw) {
  const value = asRecord(raw, 'proposal');
  exactKeys(value, PROPOSAL_KEYS, 'proposal');
  if (own(value, 'kind', 'proposal') !== 'proposal') {
    fail('INVALID_SHAPE', 'proposal.kind is invalid');
  }
  const scope = validScope(own(value, 'scope', 'proposal'));
  const observedAt = validTimestamp(own(value, 'observedAt', 'proposal'));
  const actor = validActor(own(value, 'actor', 'proposal'));
  const origin = validOrigin(own(value, 'origin', 'proposal'));
  const action = validProposalAction(own(value, 'action', 'proposal'));
  const order = validId(own(value, 'order', 'proposal'), 'proposal.order');
  const refund = validId(own(value, 'refund', 'proposal'), 'proposal.refund');
  const rawMessage = own(value, 'message', 'proposal');
  let message = null;
  if (rawMessage !== null) {
    message = validMessage(rawMessage, 'proposal.message');
    if (message !== rawMessage) {
      fail('INVALID_MESSAGE', 'proposal.message is not canonical');
    }
  }
  const accepted = own(value, 'accepted', 'proposal');
  if (accepted !== false) fail('PROPOSAL_NOT_ACCEPTED', 'proposal cannot be accepted');
  return Object.freeze({
    kind: 'proposal',
    scope,
    observedAt,
    actor,
    origin,
    action,
    order,
    refund,
    message,
    accepted: false
  });
}

const CONSENT_KEYS = ['kind', 'scope', 'observedAt', 'actor', 'origin', 'request', 'decision'];
const READ_KEYS = [
  'kind',
  'scope',
  'observedAt',
  'actor',
  'origin',
  'request',
  'outcome',
  'sourceRecordIds'
];
const CONSENT_INPUT_KEYS = ['scope', 'observedAt', 'actor', 'origin', 'request', 'decision'];
const READ_INPUT_KEYS = ['scope', 'observedAt', 'actor', 'origin', 'request', 'outcome', 'result'];
const OUTCOMES = ['succeeded', 'failed', 'unavailable'];

function validDecision(value) {
  if (value !== 'allowed' && value !== 'denied') {
    fail('INVALID_EVENT', 'consent decision is invalid');
  }
  return value;
}

function validOutcome(value) {
  if (!OUTCOMES.includes(value)) fail('INVALID_EVENT', 'read outcome is invalid');
  return value;
}

function validSourceRecordIds(value, request, outcome) {
  if (outcome !== 'succeeded') {
    if (value !== null) fail('INVALID_SHAPE', 'failed read cannot include source record IDs');
    return null;
  }
  const ids = asRecord(value, 'sourceRecordIds');
  if (request.action === 'read_promise') {
    exactKeys(ids, ['order', 'refund'], 'sourceRecordIds');
    const order = validId(own(ids, 'order', 'sourceRecordIds'), 'sourceRecordIds.order');
    const refund = validId(own(ids, 'refund', 'sourceRecordIds'), 'sourceRecordIds.refund');
    if (order !== request.order) fail('READ_MISMATCH', 'source record does not match request');
    return Object.freeze({order, refund});
  }
  exactKeys(ids, ['refund', 'creditIds'], 'sourceRecordIds');
  const refund = validId(own(ids, 'refund', 'sourceRecordIds'), 'sourceRecordIds.refund');
  if (refund !== request.refund) fail('READ_MISMATCH', 'source record does not match request');
  const rawCreditIds = own(ids, 'creditIds', 'sourceRecordIds');
  if (!Array.isArray(rawCreditIds)) {
    fail('INVALID_SHAPE', 'sourceRecordIds.creditIds must be an array');
  }
  if (rawCreditIds.length > EVIDENCE_LIMITS.maxCredits) {
    fail('LIMIT_EXCEEDED', 'sourceRecordIds has too many credit IDs');
  }
  const creditIds = [];
  for (let index = 0; index < rawCreditIds.length; index += 1) {
    const id = validId(rawCreditIds[index], 'sourceRecordIds.creditIds');
    if (index > 0 && !(creditIds[index - 1] < id)) {
      fail('INVALID_SHAPE', 'credit IDs must be unique and sorted');
    }
    creditIds.push(id);
  }
  return Object.freeze({refund, creditIds: Object.freeze(creditIds)});
}

function validateSingleEvent(raw) {
  const value = asRecord(raw, 'event');
  const kind = own(value, 'kind', 'event');
  if (kind === 'consent') {
    exactKeys(value, CONSENT_KEYS, 'consent event');
    const scope = validScope(own(value, 'scope', 'consent event'));
    const observedAt = validTimestamp(own(value, 'observedAt', 'consent event'));
    const actor = validActor(own(value, 'actor', 'consent event'));
    const origin = validOrigin(own(value, 'origin', 'consent event'));
    const request = validRequest(own(value, 'request', 'consent event'), 'consent event.request');
    const decision = validDecision(own(value, 'decision', 'consent event'));
    return Object.freeze({
      kind: 'consent',
      scope,
      observedAt,
      actor,
      origin,
      request,
      decision
    });
  }
  if (kind === 'read') {
    exactKeys(value, READ_KEYS, 'read event');
    const scope = validScope(own(value, 'scope', 'read event'));
    const observedAt = validTimestamp(own(value, 'observedAt', 'read event'));
    const actor = validActor(own(value, 'actor', 'read event'));
    const origin = validOrigin(own(value, 'origin', 'read event'));
    const request = validRequest(own(value, 'request', 'read event'), 'read event.request');
    const outcome = validOutcome(own(value, 'outcome', 'read event'));
    const sourceRecordIds = validSourceRecordIds(
      own(value, 'sourceRecordIds', 'read event'),
      request,
      outcome
    );
    return Object.freeze({
      kind: 'read',
      scope,
      observedAt,
      actor,
      origin,
      request,
      outcome,
      sourceRecordIds
    });
  }
  fail('INVALID_EVENT', 'event kind is invalid');
}

export function createConsentEvent(input) {
  const value = asRecord(input, 'consent input');
  exactKeys(value, CONSENT_INPUT_KEYS, 'consent input');
  const scope = validScope(own(value, 'scope', 'consent input'));
  const observedAt = validTimestamp(own(value, 'observedAt', 'consent input'));
  const actor = validActor(own(value, 'actor', 'consent input'));
  const origin = validOrigin(own(value, 'origin', 'consent input'));
  const request = validRequest(own(value, 'request', 'consent input'), 'consent input.request');
  const decision = validDecision(own(value, 'decision', 'consent input'));
  return Object.freeze({
    kind: 'consent',
    scope,
    observedAt,
    actor,
    origin,
    request,
    decision
  });
}

export function createReadEvent(input) {
  const value = asRecord(input, 'read input');
  allowedKeys(value, READ_INPUT_KEYS, 'read input');
  for (const key of ['scope', 'observedAt', 'actor', 'origin', 'request', 'outcome']) {
    if (!hasOwn(value, key)) fail('INVALID_SHAPE', `read input is missing ${key}`);
  }
  const scope = validScope(own(value, 'scope', 'read input'));
  const observedAt = validTimestamp(own(value, 'observedAt', 'read input'));
  const actor = validActor(own(value, 'actor', 'read input'));
  const origin = validOrigin(own(value, 'origin', 'read input'));
  const request = validRequest(own(value, 'request', 'read input'), 'read input.request');
  const outcome = validOutcome(own(value, 'outcome', 'read input'));
  let sourceRecordIds = null;
  if (outcome === 'succeeded') {
    if (!hasOwn(value, 'result')) fail('INVALID_SHAPE', 'successful read requires a result');
    const result = own(value, 'result', 'read input');
    if (request.action === 'read_promise') {
      const record = validatePromiseRecord(result);
      if (record.order !== request.order) {
        fail('READ_MISMATCH', 'read result does not match request');
      }
      sourceRecordIds = Object.freeze({order: record.order, refund: record.refund});
    } else {
      const record = validateLedgerRecord(result);
      if (record.refund !== request.refund) {
        fail('READ_MISMATCH', 'read result does not match request');
      }
      sourceRecordIds = Object.freeze({
        refund: record.refund,
        creditIds: Object.freeze(record.credits.map(credit => credit.id))
      });
    }
  } else if (hasOwn(value, 'result') && value.result !== undefined) {
    fail('INVALID_SHAPE', 'failed read cannot include result data');
  }
  return Object.freeze({
    kind: 'read',
    scope,
    observedAt,
    actor,
    origin,
    request,
    outcome,
    sourceRecordIds
  });
}

function validateEventSequence(scope, events) {
  let lastTime = null;
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (event.scope !== scope) fail('SCOPE_MISMATCH', 'event scope does not match collection');
    if (lastTime !== null && event.observedAt < lastTime) {
      fail('TIME_ORDER', 'observation times must not go backwards');
    }
    lastTime = event.observedAt;
    if (event.kind === 'read') {
      const previous = index > 0 ? events[index - 1] : null;
      if (
        !previous ||
        previous.kind !== 'consent' ||
        previous.decision !== 'allowed' ||
        previous.scope !== event.scope ||
        previous.origin !== event.origin ||
        !sameRequest(previous.request, event.request)
      ) {
        fail('CONSENT_REQUIRED', 'read outcome requires matching allowed consent immediately before it');
      }
    }
  }
}

export function createEvidenceCollection(scope) {
  const cleanScope = validScope(scope);
  return Object.freeze({
    version: EVIDENCE_VERSION,
    scope: cleanScope,
    events: Object.freeze([])
  });
}

export function validateEvidenceCollection(raw) {
  const value = asRecord(raw, 'collection');
  exactKeys(value, ['version', 'scope', 'events'], 'collection');
  if (own(value, 'version', 'collection') !== EVIDENCE_VERSION) {
    fail('UNSUPPORTED_VERSION', 'unsupported collection version');
  }
  const scope = validScope(own(value, 'scope', 'collection'));
  const rawEvents = own(value, 'events', 'collection');
  if (!Array.isArray(rawEvents)) fail('INVALID_SHAPE', 'collection.events must be an array');
  if (rawEvents.length > EVIDENCE_LIMITS.maxEvents) {
    fail('LIMIT_EXCEEDED', 'collection has too many events');
  }
  const events = [];
  for (let index = 0; index < rawEvents.length; index += 1) {
    events.push(validateSingleEvent(rawEvents[index]));
  }
  validateEventSequence(scope, events);
  return Object.freeze({
    version: EVIDENCE_VERSION,
    scope,
    events: Object.freeze(events)
  });
}

export function appendEvidenceEvent(collection, event) {
  const cleanCollection = validateEvidenceCollection(collection);
  const cleanEvent = validateSingleEvent(event);
  if (cleanEvent.scope !== cleanCollection.scope) {
    fail('SCOPE_MISMATCH', 'event scope does not match collection');
  }
  if (cleanCollection.events.length >= EVIDENCE_LIMITS.maxEvents) {
    fail('LIMIT_EXCEEDED', 'event collection is full');
  }
  const events = [...cleanCollection.events, cleanEvent];
  validateEventSequence(cleanCollection.scope, events);
  return Object.freeze({
    version: EVIDENCE_VERSION,
    scope: cleanCollection.scope,
    events: Object.freeze(events)
  });
}

export function recordConsent(collection, input) {
  const cleanCollection = validateEvidenceCollection(collection);
  const value = asRecord(input, 'consent input');
  allowedKeys(value, CONSENT_INPUT_KEYS, 'consent input');
  if (hasOwn(value, 'scope')) {
    const scope = validScope(value.scope);
    if (scope !== cleanCollection.scope) {
      fail('SCOPE_MISMATCH', 'event scope does not match collection');
    }
  }
  const event = createConsentEvent({
    scope: cleanCollection.scope,
    observedAt: own(value, 'observedAt', 'consent input'),
    actor: own(value, 'actor', 'consent input'),
    origin: own(value, 'origin', 'consent input'),
    request: own(value, 'request', 'consent input'),
    decision: own(value, 'decision', 'consent input')
  });
  return appendEvidenceEvent(cleanCollection, event);
}

export function recordRead(collection, input) {
  const cleanCollection = validateEvidenceCollection(collection);
  const value = asRecord(input, 'read input');
  allowedKeys(value, READ_INPUT_KEYS, 'read input');
  if (hasOwn(value, 'scope')) {
    const scope = validScope(value.scope);
    if (scope !== cleanCollection.scope) {
      fail('SCOPE_MISMATCH', 'event scope does not match collection');
    }
  }
  const eventInput = {
    scope: cleanCollection.scope,
    observedAt: own(value, 'observedAt', 'read input'),
    actor: own(value, 'actor', 'read input'),
    origin: own(value, 'origin', 'read input'),
    request: own(value, 'request', 'read input'),
    outcome: own(value, 'outcome', 'read input')
  };
  if (hasOwn(value, 'result')) eventInput.result = value.result;
  return appendEvidenceEvent(cleanCollection, createReadEvent(eventInput));
}

export function createSnapshot(facts) {
  const checked = validateEvidenceFacts(facts);
  const canonical = JSON.stringify({promise: checked.promise, ledger: checked.ledger});
  return Object.freeze({
    version: EVIDENCE_VERSION,
    canonical,
    promise: checked.promise,
    ledger: checked.ledger
  });
}

export function validateSnapshot(raw) {
  const value = asRecord(raw, 'snapshot');
  exactKeys(value, ['version', 'canonical', 'promise', 'ledger'], 'snapshot');
  if (own(value, 'version', 'snapshot') !== EVIDENCE_VERSION) {
    fail('UNSUPPORTED_VERSION', 'unsupported snapshot version');
  }
  const promise = validatePromiseStrict(own(value, 'promise', 'snapshot'));
  const ledger = validateLedgerStrict(own(value, 'ledger', 'snapshot'));
  const checked = validateEvidenceFacts({promise, ledger});
  const canonical = JSON.stringify({promise: checked.promise, ledger: checked.ledger});
  const rawCanonical = own(value, 'canonical', 'snapshot');
  if (typeof rawCanonical !== 'string' || rawCanonical !== canonical) {
    fail('SNAPSHOT_TAMPERED', 'snapshot canonical value does not match facts');
  }
  const clean = Object.freeze({
    version: EVIDENCE_VERSION,
    canonical,
    promise: checked.promise,
    ledger: checked.ledger
  });
  if (!strictSame(value, clean)) fail('SNAPSHOT_TAMPERED', 'snapshot is not in canonical form');
  return clean;
}

export function snapshotChanged(approved, fresh) {
  const left = validateSnapshot(approved);
  const right = validateSnapshot(fresh);
  return left.canonical !== right.canonical;
}

export function assertSnapshotUnchanged(approved, fresh) {
  const left = validateSnapshot(approved);
  const right = validateSnapshot(fresh);
  if (left.canonical !== right.canonical) {
    fail('SNAPSHOT_CHANGED', 'Stale approval: evidence records changed');
  }
  return true;
}

export function describeSnapshotChange(approved, fresh) {
  const left = validateSnapshot(approved);
  const right = validateSnapshot(fresh);
  const fields = [];
  for (const field of PROMISE_KEYS) {
    if (left.promise[field] !== right.promise[field]) {
      fields.push(Object.freeze({source: 'promise', field}));
    }
  }
  for (const field of ['refund', 'currency', 'destination', 'asOf', 'complete']) {
    if (left.ledger[field] !== right.ledger[field]) {
      fields.push(Object.freeze({source: 'ledger', field}));
    }
  }
  if (!strictSame(left.ledger.credits, right.ledger.credits)) {
    fields.push(Object.freeze({source: 'ledger', field: 'credits'}));
  }
  const changed = left.canonical !== right.canonical;
  if (changed !== (fields.length > 0)) {
    fail('SNAPSHOT_TAMPERED', 'snapshot difference was not classified');
  }
  const sources = [];
  for (const entry of fields) {
    if (!sources.includes(entry.source)) sources.push(entry.source);
  }
  return Object.freeze({
    changed,
    sources: Object.freeze(sources),
    fields: Object.freeze(fields)
  });
}

const REPORT_KEYS = [
  'format',
  'version',
  'scope',
  'events',
  'facts',
  'comparison',
  'proposal',
  'verdict'
];

function buildVerdict(comparison) {
  return Object.freeze({
    accepted: true,
    basis: 'recomputed_from_included_facts',
    title: comparison.title,
    settled: comparison.settled,
    pending: comparison.pending,
    gap: comparison.gap,
    overdue: comparison.overdue
  });
}

function lastReadEvent(events, action) {
  let found = null;
  for (const event of events) {
    if (event.kind === 'read' && event.request.action === action) found = event;
  }
  return found;
}

function verifyReadsMatchFacts(events, facts) {
  const promiseRead = lastReadEvent(events, 'read_promise');
  const creditsRead = lastReadEvent(events, 'read_credits');
  if (!promiseRead || promiseRead.outcome !== 'succeeded' || !promiseRead.sourceRecordIds) {
    fail('EVIDENCE_MISSING', 'report requires a successful promise read');
  }
  if (!creditsRead || creditsRead.outcome !== 'succeeded' || !creditsRead.sourceRecordIds) {
    fail('EVIDENCE_MISSING', 'report requires a successful credits read');
  }
  const promiseIds = promiseRead.sourceRecordIds;
  if (promiseIds.order !== facts.promise.order || promiseIds.refund !== facts.promise.refund) {
    fail('SOURCE_RECORD_MISMATCH', 'promise read IDs do not match included facts');
  }
  const creditIds = creditsRead.sourceRecordIds.creditIds;
  const expectedIds = facts.ledger.credits.map(credit => credit.id);
  if (
    creditsRead.sourceRecordIds.refund !== facts.ledger.refund ||
    creditIds.length !== expectedIds.length ||
    creditIds.some((id, index) => id !== expectedIds[index])
  ) {
    fail('SOURCE_RECORD_MISMATCH', 'credits read IDs do not match included facts');
  }
}

function cleanReportProposal(rawProposal, scope, facts) {
  if (rawProposal === null) return null;
  const proposal = validateProposal(rawProposal);
  if (proposal.scope !== scope) {
    fail('SCOPE_MISMATCH', 'proposal scope does not match report');
  }
  if (proposal.order !== facts.promise.order || proposal.refund !== facts.promise.refund) {
    fail('PROPOSAL_MISMATCH', 'proposal does not match included facts');
  }
  return proposal;
}

export function createEvidenceReport(input) {
  const value = asRecord(input, 'report input');
  allowedKeys(value, ['collection', 'promise', 'ledger', 'proposal'], 'report input');
  for (const key of ['collection', 'promise', 'ledger']) {
    if (!hasOwn(value, key)) fail('INVALID_SHAPE', `report input is missing ${key}`);
  }
  const collection = validateEvidenceCollection(own(value, 'collection', 'report input'));
  const facts = validateEvidenceFacts({
    promise: own(value, 'promise', 'report input'),
    ledger: own(value, 'ledger', 'report input')
  });
  const rawProposal = hasOwn(value, 'proposal') ? value.proposal : null;
  const proposal = rawProposal == null
    ? null
    : cleanReportProposal(rawProposal, collection.scope, facts);
  verifyReadsMatchFacts(collection.events, facts);
  const comparison = facts.comparison;
  const verdict = buildVerdict(comparison);
  const report = Object.freeze({
    format: EVIDENCE_FORMAT,
    version: EVIDENCE_VERSION,
    scope: collection.scope,
    events: collection.events,
    facts: Object.freeze({promise: facts.promise, ledger: facts.ledger}),
    comparison,
    proposal,
    verdict
  });
  return recomputeEvidenceReport(report);
}

export function recomputeEvidenceReport(rawReport) {
  const report = asRecord(rawReport, 'report');
  exactKeys(report, REPORT_KEYS, 'report');
  if (own(report, 'format', 'report') !== EVIDENCE_FORMAT) {
    fail('INVALID_FORMAT', 'evidence report format is invalid');
  }
  if (own(report, 'version', 'report') !== EVIDENCE_VERSION) {
    fail('UNSUPPORTED_VERSION', 'unsupported evidence report version');
  }
  const scope = validScope(own(report, 'scope', 'report'));
  const rawEvents = own(report, 'events', 'report');
  if (!Array.isArray(rawEvents)) fail('INVALID_SHAPE', 'report.events must be an array');
  const collection = validateEvidenceCollection({
    version: EVIDENCE_VERSION,
    scope,
    events: rawEvents
  });
  const facts = validateFactsStrict(own(report, 'facts', 'report'));
  const comparison = facts.comparison;
  const verdict = buildVerdict(comparison);
  verifyReadsMatchFacts(collection.events, facts);
  const rawProposal = own(report, 'proposal', 'report');
  const proposal = rawProposal === null
    ? null
    : cleanReportProposal(rawProposal, scope, facts);
  const claimedComparison = own(report, 'comparison', 'report');
  if (!strictSame(claimedComparison, comparison)) {
    fail('COMPARISON_MISMATCH', 'report comparison does not match included facts');
  }
  const claimedVerdict = own(report, 'verdict', 'report');
  if (!strictSame(claimedVerdict, verdict)) {
    fail('VERDICT_MISMATCH', 'report verdict is not the accepted recomputed verdict');
  }
  const canonical = Object.freeze({
    format: EVIDENCE_FORMAT,
    version: EVIDENCE_VERSION,
    scope,
    events: collection.events,
    facts: Object.freeze({promise: facts.promise, ledger: facts.ledger}),
    comparison,
    proposal,
    verdict
  });
  if (!strictSame(report, canonical)) {
    fail('REPORT_MISMATCH', 'evidence report is not in canonical form');
  }
  return canonical;
}

const textEncoder = new TextEncoder();

function utf8Bytes(text) {
  return textEncoder.encode(text).length;
}

export function serializeEvidenceReport(rawReport) {
  const report = recomputeEvidenceReport(rawReport);
  const json = JSON.stringify(report, null, 2);
  if (utf8Bytes(json) > EVIDENCE_LIMITS.maxReportBytes) {
    fail('LIMIT_EXCEEDED', 'evidence report is too large');
  }
  return json;
}

export function parseEvidenceReport(text) {
  if (typeof text !== 'string') {
    fail('INVALID_SHAPE', 'evidence report JSON must be a string');
  }
  if (text.length > EVIDENCE_LIMITS.maxReportBytes) {
    fail('LIMIT_EXCEEDED', 'evidence report is too large');
  }
  if (utf8Bytes(text) > EVIDENCE_LIMITS.maxReportBytes) {
    fail('LIMIT_EXCEEDED', 'evidence report is too large');
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    fail('INVALID_JSON', 'evidence report is not valid JSON');
  }
  return recomputeEvidenceReport(parsed);
}
