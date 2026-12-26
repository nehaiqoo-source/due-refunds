import test from 'node:test';
import assert from 'node:assert/strict';
import { compare } from '../shared/reconcile.js';
import {
  listScenarios, getScenario, orderFor, creditsFor, validateCustom
} from '../shared/scenarios.js';

test('lists named fixtures with unique IDs, December 2026 dates and integer paise', () => {
  const list = listScenarios();
  assert.equal(list.length, 7);
  assert.equal(new Set(list.map(s => s.orderId)).size, 7);
  assert.equal(new Set(list.map(s => s.refundId)).size, 7);
  for (const s of list) {
    const order = orderFor(s.orderId);
    const credits = creditsFor(s.refundId);
    assert.equal(order.order, s.orderId);
    assert.equal(order.refund, s.refundId);
    assert.equal(credits.refund, s.refundId);
    assert.match(order.dueISO, /^2026-12-\d\d$/);
    assert.match(credits.asOf, /^2026-12-\d\d$/);
    assert.ok(Number.isInteger(order.paise) && order.paise > 0);
    for (const row of credits.credits) assert.ok(Number.isInteger(row.paise) && row.paise > 0);
  }
  assert.deepEqual(list.slice(0, 7).map(s => s.orderId), [
    'R-104', 'R-105', 'R-106', 'R-107', 'R-108', 'R-109', 'R-110'
  ]);
});

test('partial R-104/RF-82 reports an overdue 150000 paise gap', () => {
  const verdict = compare(orderFor('R-104'), creditsFor('RF-82'));
  assert.equal(verdict.settled, 349900);
  assert.equal(verdict.pending, 0);
  assert.equal(verdict.gap, 150000);
  assert.equal(verdict.overdue, true);
  assert.equal(verdict.title, '₹1,500 missing');
});

test('R-105/RF-83 is still due, R-106/RF-84 is full and R-107/RF-85 is pending', () => {
  const due = compare(orderFor('R-105'), creditsFor('RF-83'));
  assert.equal(due.gap, 200000);
  assert.equal(due.overdue, false);
  assert.equal(due.title, '₹2,000 still due');

  const full = compare(orderFor('R-106'), creditsFor('RF-84'));
  assert.equal(full.gap, 0);
  assert.equal(full.settled, 899900);
  assert.equal(full.title, 'Refund received in full');

  const pending = compare(orderFor('R-107'), creditsFor('RF-85'));
  assert.equal(pending.gap, 0);
  assert.equal(pending.pending, 150000);
  assert.equal(pending.title, '₹1,500 pending');
});

test('R-108/RF-86 exposes original paise, deduction reason and resulting promise', () => {
  const order = orderFor('R-108');
  assert.equal(order.originalPaise, 499900);
  assert.equal(order.deductionPaise, 50000);
  assert.equal(order.paise, 449900);
  assert.equal(order.paise, order.originalPaise - order.deductionPaise);
  assert.ok(order.deductionReason.trim().length > 0);
  assert.equal(compare(order, creditsFor('RF-86')).gap, 0);
});

test('R-109/RF-87 conflict and R-110/RF-88 unavailable fail closed', () => {
  const conflict = creditsFor('RF-87');
  assert.equal(conflict.credits[0].id, conflict.credits[1].id);
  assert.throws(() => compare(orderFor('R-109'), conflict), /Incomplete or inconsistent/);
  assert.throws(() => validateCustom(orderFor('R-109'), conflict), /Incomplete or inconsistent/);

  const unavailable = creditsFor('RF-88');
  assert.equal(unavailable.complete, false);
  assert.throws(() => compare(orderFor('R-110'), unavailable), /Incomplete or inconsistent/);
  assert.throws(() => validateCustom(orderFor('R-110'), unavailable), /Incomplete or inconsistent/);
});

test('validateCustom delegates to compare without mutating its inputs', () => {
  const promise = {
    order: 'R-900', refund: 'RF-90', paise: 100000, due: '10 Dec 2026',
    status: 'Custom', currency: 'INR', destination: 'card-9999', dueISO: '2026-12-10'
  };
  const ledger = {
    refund: 'RF-90', currency: 'INR', destination: 'card-9999', asOf: '2026-12-11',
    complete: true, credits: [{ id: 'C-90', paise: 100000, status: 'settled' }]
  };
  const before = structuredClone({ promise, ledger });
  const verdict = validateCustom(promise, ledger);
  assert.equal(verdict.gap, 0);
  assert.equal(verdict.title, 'Refund received in full');
  verdict.rows[0].paise = 1;
  assert.deepEqual({ promise, ledger }, before);
});

test('lookups accept order/refund/short names and always return fresh clones', () => {
  assert.equal(getScenario('R-104').id, 'partial');
  assert.equal(getScenario('rf-83').order.order, 'R-105');
  assert.equal(getScenario('cancellation').order.order, 'R-108');
  assert.equal(orderFor('partial').order, 'R-104');
  assert.equal(creditsFor('rf-82').credits[0].paise, 349900);

  const order = orderFor('R-104');
  order.paise = 1;
  order.extra = true;
  assert.equal(orderFor('R-104').paise, 499900);
  assert.equal('extra' in orderFor('R-104'), false);

  const credits = creditsFor('RF-82');
  credits.credits[0].status = 'pending';
  credits.credits.push({ id: 'C-X', paise: 1, status: 'settled' });
  assert.equal(creditsFor('RF-82').credits.length, 1);
  assert.equal(creditsFor('RF-82').credits[0].status, 'settled');

  const list = listScenarios();
  list[0].orderId = 'R-000';
  assert.equal(listScenarios()[0].orderId, 'R-104');
});
