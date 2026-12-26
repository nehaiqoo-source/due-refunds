import test from 'node:test';
import assert from 'node:assert/strict';
import {paise,parseTable,promiseDetails,matchReason,pdfRows} from '../apps/shopper/statement.js';
test('INR grouping and invalid money',()=>{
  assert.equal(paise('₹1,23,456.78'),12345678);
  for(const x of ['-50','50 DR','1,00','50.008','10 USD'])assert.equal(paise(x),0);
});
test('credit column excludes withdrawals, pending and balances',()=>{
  const rows=parseTable([['Txn Date','Narration','Debit','Credit','Balance'],...['Shop','pending','reversed','failed'].map(x=>['01/01/26',x,'','240','900']),['02/01/26','cash','400','','500']]);
  assert.equal(rows.length,1);
  assert.equal(rows[0].amount,24000);
});
test('amount needs a credit marker',()=>{
  assert.equal(parseTable([['Date','Amount','Type'],...['DR','CR',''].map(x=>['2026-01-02','42',x])]).length,1);
});
test('reference outweighs amount',()=>{
  const info=promiseDetails('Merchant: Atlas Books\nRefund ID: AB-1234');
  assert.equal(matchReason({description:'UPI AB1234',amount:10},info.merchant,info.reference,20),'Reference match');
});
test('ambiguous PDF balance skipped',()=>{
  assert.deepEqual(pdfRows([[{str:'03/01/2026 ABC 200.00 DR 500.00 CR'}]]),[]);
});
