import { EvidenceError, validateLedgerRecord, validatePromiseRecord } from './evidence.js';

const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const fail = (code, message) => { throw new EvidenceError(code, message); };
const isPlain = value => value !== null && typeof value === 'object' &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const deepFreeze = value => {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  Object.values(value).forEach(deepFreeze);
  return value;
};

export const DUE_CONNECT_ROLES = Object.freeze(['merchant', 'ledger']);
const SPECS = Object.freeze({
  merchant: deepFreeze({ action: 'read_promise', description: 'Look up a refund. Choose focus based on the question.',
    key: 'order', recordKeys: ['order', 'refund', 'paise', 'currency', 'destination', 'dueISO'],
    schema: { type: 'object', properties: {
      order: { type: 'string', description: 'Exact order ID including the dash' },
      focus: { type: 'string', enum: ['amount', 'date', 'reference', 'status', 'summary'] }
    }, required: ['order'], additionalProperties: false } }),
  ledger: deepFreeze({ action: 'read_credits', description: 'Read credits for a single refund reference.',
    key: 'refund', recordKeys: ['refund', 'currency', 'destination', 'asOf', 'complete', 'credits'],
    schema: { type: 'object', properties: {
      focus: { type: 'string' },
      refund: { type: 'string', description: 'Exact refund reference including dash' }
    }, required: ['refund'], additionalProperties: false } })
});
const CREDIT_KEYS = ['id', 'paise', 'status'];
const CONFIG_KEYS = ['role', 'callerOrigins', 'network', 'read'];
const built = new WeakSet();

function exactKeys(value, keys, label) {
  if (!isPlain(value)) fail('INVALID_SHAPE', `${label} must be a plain object`);
  if (Object.keys(value).length !== keys.length || keys.some(key => !hasOwn(value, key))) {
    fail('INVALID_SHAPE', `${label} has unexpected or missing fields`);
  }
}
function validateReadRequest(role, input) {
  const spec = SPECS[role];
  if (!isPlain(input)) fail('INVALID_REQUEST', 'request must be a plain object');
  if (Object.keys(input).some(key => key !== spec.key && key !== 'focus')) fail('INVALID_REQUEST', 'request has unexpected fields');
  const value = hasOwn(input, spec.key) ? input[spec.key] : undefined;
  if (typeof value !== 'string' || !value || value.trim() !== value) fail('INVALID_REQUEST', `request.${spec.key} is invalid`);
  let focus = 'summary';
  if (hasOwn(input, 'focus')) {
    const allowed = spec.schema.properties.focus.enum;
    if (typeof input.focus !== 'string' || (allowed && !allowed.includes(input.focus))) fail('INVALID_REQUEST', 'request.focus is invalid');
    focus = input.focus;
  }
  return Object.freeze({ [spec.key]: value, focus });
}
function validateRoleRecord(role, raw) {
  const clean = role === 'merchant' ? validatePromiseRecord(raw) : validateLedgerRecord(raw);
  exactKeys(raw, SPECS[role].recordKeys, `${role} record`);
  if (role === 'ledger') for (const credit of raw.credits) exactKeys(credit, CREDIT_KEYS, 'ledger credit');
  return clean;
}
function validOrigin(value) {
  if (typeof value !== 'string') return false;
  let url; try { url = new URL(value); } catch { return false; }
  return /^https?:$/.test(url.protocol) && url.origin === value && !url.username && !url.password;
}
function validateCallerOrigins(value) {
  if (!Array.isArray(value) || !value.length) fail('INVALID_CONFIG', 'callerOrigins must be a non-empty array of allowed origins');
  const seen = new Set();
  for (const origin of value) {
    if (!validOrigin(origin) || seen.has(origin)) fail('INVALID_CONFIG', 'callerOrigins must contain distinct canonical http(s) origins');
    seen.add(origin);
  }
  return Object.freeze([...value]);
}
function validateNetwork(value) {
  if (!isPlain(value) || Object.keys(value).length !== 2 || !hasOwn(value, 'url') || !hasOwn(value, 'label')) {
    fail('INVALID_CONFIG', 'network must have exact url and label fields');
  }
  let parsed = null; try { parsed = new URL(value.url); } catch {}
  if (!parsed || !/^https?:$/.test(parsed.protocol) || parsed.href !== value.url || parsed.username ||
      parsed.password || parsed.search || parsed.hash || parsed.pathname === '/') {
    fail('INVALID_CONFIG', 'network.url must be a canonical http(s) endpoint');
  }
  if (typeof value.label !== 'string' || !value.label.trim() || value.label.trim() !== value.label) {
    fail('INVALID_CONFIG', 'network.label must be a trimmed non-empty string');
  }
  return Object.freeze({ url: value.url, label: value.label });
}

export function createDueCapability(config) {
  if (!isPlain(config)) fail('INVALID_CONFIG', 'config must be a plain object');
  if (Object.keys(config).some(key => !CONFIG_KEYS.includes(key))) fail('INVALID_CONFIG', 'config has unexpected fields');
  for (const key of CONFIG_KEYS) if (!hasOwn(config, key)) fail('INVALID_CONFIG', `config is missing ${key}`);
  if (!DUE_CONNECT_ROLES.includes(config.role)) fail('INVALID_CONFIG', 'role must be merchant or ledger');
  if (typeof config.read !== 'function') fail('INVALID_CONFIG', 'read must be a function');
  const { role, read } = config, spec = SPECS[role];
  const callerOrigins = validateCallerOrigins(config.callerOrigins);
  const network = validateNetwork(config.network);
  const capability = {
    role, action: spec.action, description: spec.description, callerOrigins, network,
    inputSchema: spec.schema, validateRequest: input => validateReadRequest(role, input),
    validateRecord: raw => validateRoleRecord(role, raw),
    async execute(input) {
      const request = validateReadRequest(role, input);
      const record = validateRoleRecord(role, await read(request));
      if (record[spec.key] !== request[spec.key]) fail('READ_MISMATCH', 'read result does not match request');
      return deepFreeze({ ...record, focus: request.focus });
    }
  };
  Object.freeze(capability); built.add(capability);
  return capability;
}

export function registerDueCapability(actions, capability) {
  if (!capability || !built.has(capability)) fail('INVALID_CONFIG', 'capability must be built by createDueCapability');
  if (!actions || typeof actions.register !== 'function') fail('INVALID_CONFIG', 'actions.register must be a function');
  actions.register(Object.freeze({
    name: capability.action, description: capability.description, effect: 'read', availability: 'bridge',
    callerOrigins: capability.callerOrigins, inputSchema: capability.inputSchema, execute: capability.execute
  }));
  return capability;
}
