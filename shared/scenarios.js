import { compare } from './reconcile.js';

const clone = value => structuredClone(value);
const key = value => String(value).trim().toLowerCase().replace(/[\s_]+/g, '-');
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

const SCENARIOS = [
  {
    id: 'partial', name: 'Partial with overdue gap', aliases: ['overdue', 'partial-refund'],
    order: {
      order: 'R-104', refund: 'RF-82', paise: 499900, due: '17 Dec 2026',
      status: 'Marked complete', currency: 'INR', destination: 'card-4242', dueISO: '2026-12-17'
    },
    credits: {
      refund: 'RF-82', currency: 'INR', destination: 'card-4242', asOf: '2026-12-19',
      complete: true, credits: [{ id: 'C-17', paise: 349900, status: 'settled' }]
    }
  },
  {
    id: 'still-due', name: 'Still due', aliases: ['due'],
    order: {
      order: 'R-105', refund: 'RF-83', paise: 299900, due: '20 Dec 2026',
      status: 'Marked complete', currency: 'INR', destination: 'card-1005', dueISO: '2026-12-20'
    },
    credits: {
      refund: 'RF-83', currency: 'INR', destination: 'card-1005', asOf: '2026-12-18',
      complete: true, credits: [{ id: 'C-83', paise: 99900, status: 'settled' }]
    }
  },
  {
    id: 'full', name: 'Refund received in full', aliases: ['complete', 'paid'],
    order: {
      order: 'R-106', refund: 'RF-84', paise: 899900, due: '12 Dec 2026',
      status: 'Marked complete', currency: 'INR', destination: 'bank-1006', dueISO: '2026-12-12'
    },
    credits: {
      refund: 'RF-84', currency: 'INR', destination: 'bank-1006', asOf: '2026-12-11',
      complete: true, credits: [
        { id: 'C-84A', paise: 499900, status: 'settled' },
        { id: 'C-84B', paise: 400000, status: 'settled' }
      ]
    }
  },
  {
    id: 'pending', name: 'Pending balance', aliases: ['awaiting'],
    order: {
      order: 'R-107', refund: 'RF-85', paise: 249900, due: '22 Dec 2026',
      status: 'Marked complete', currency: 'INR', destination: 'card-1007', dueISO: '2026-12-22'
    },
    credits: {
      refund: 'RF-85', currency: 'INR', destination: 'card-1007', asOf: '2026-12-19',
      complete: true, credits: [
        { id: 'C-85A', paise: 99900, status: 'settled' },
        { id: 'C-85B', paise: 150000, status: 'pending' }
      ]
    }
  },
  {
    id: 'cancellation-deduction', name: 'Cancellation deduction', aliases: ['cancellation', 'deduction'],
    order: {
      order: 'R-108', refund: 'RF-86', paise: 449900, originalPaise: 499900,
      deductionPaise: 50000, deductionReason: 'Cancellation fee', due: '12 Dec 2026',
      status: 'Cancelled with deduction', currency: 'INR', destination: 'bank-1008', dueISO: '2026-12-12'
    },
    credits: {
      refund: 'RF-86', currency: 'INR', destination: 'bank-1008', asOf: '2026-12-18',
      complete: true, credits: [{ id: 'C-86', paise: 449900, status: 'settled' }]
    }
  },
  {
    id: 'conflict', name: 'Conflicting payment record', aliases: ['conflicting', 'conflicting-payment-record'],
    order: {
      order: 'R-109', refund: 'RF-87', paise: 399900, due: '14 Dec 2026',
      status: 'Marked complete', currency: 'INR', destination: 'card-1009', dueISO: '2026-12-14'
    },
    credits: {
      refund: 'RF-87', currency: 'INR', destination: 'card-1009', asOf: '2026-12-18',
      complete: true, credits: [
        { id: 'C-87', paise: 199900, status: 'settled' },
        { id: 'C-87', paise: 299900, status: 'settled' }
      ]
    }
  },
  {
    id: 'unavailable', name: 'Payment records unavailable', aliases: ['missing-payment-records'],
    order: {
      order: 'R-110', refund: 'RF-88', paise: 149900, due: '19 Dec 2026',
      status: 'Marked complete', currency: 'INR', destination: 'card-1010', dueISO: '2026-12-19'
    },
    credits: {
      refund: 'RF-88', currency: 'INR', destination: 'card-1010', asOf: '2026-12-18',
      complete: false, credits: []
    }
  }
].map(scenario => ({
  ...scenario,
  available: scenario.id !== 'unavailable',
  failClosed: scenario.id === 'conflict' || scenario.id === 'unavailable'
}));

function find(value) {
  const wanted = key(value);
  const hit = SCENARIOS.find(s =>
    key(s.id) === wanted || key(s.order.order) === wanted || key(s.order.refund) === wanted ||
    s.aliases.some(alias => key(alias) === wanted));
  if (!hit) throw new RangeError(`Unknown scenario: ${value}`);
  return hit;
}

export function listScenarios() {
  return SCENARIOS.map(s => clone({
    id: s.id, name: s.name, orderId: s.order.order, refundId: s.order.refund,
    order: s.order.order, refund: s.order.refund, available: s.available, failClosed: s.failClosed
  }));
}

export function getScenario(id) {
  const s = find(id);
  return clone({
    id: s.id, name: s.name, orderId: s.order.order, refundId: s.order.refund,
    order: s.order, credits: s.credits, promise: s.order, ledger: s.credits,
    available: s.available, failClosed: s.failClosed
  });
}

export function orderFor(id) {
  return clone(find(id).order);
}

export function creditsFor(refund) {
  return clone(find(refund).credits);
}

export function validateCustom(promise, ledger) {
  if (!isObject(promise) || !isObject(ledger)) {
    throw Error('Incomplete or inconsistent refund records');
  }
  return compare(clone(promise), clone(ledger));
}
