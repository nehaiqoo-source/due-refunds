import {test} from 'node:test';
import assert from 'node:assert/strict';
import {extract} from '../apps/shopper/extract.js';
test('Indian grouping, paise, credit status and deadline',()=>{
  assert.deepEqual(extract('Refund approved Rs. 1,20,000.75\nDue: 2026-12-19\nRefund of ₹500 has been credited\nRefund pending INR 125'),{promised:'120000.75',received:'500',pending:'125',due:'2026-12-19'});
});
test('declines uncertain records',()=>{
  assert.deepEqual(extract('Total ₹800\nNot credited ₹200\nRefund ₹500\nRefund ₹600\nDue 31 Feb 2026\nPending ₹2.345'),{promised:'',received:'',pending:'',due:''});
});
test('future credit is not money received',()=>{
  assert.equal(extract('₹800 will be credited by 1 Jan 2027').promised,'800');
});
