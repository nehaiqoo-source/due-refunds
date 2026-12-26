import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTable,pdfRows,rankCredits} from '../apps/shopper/statement.js';
import {invoiceFields} from '../apps/shopper/documents.js';
// Synthetic column layouts only. These are not certified bank exports.
for(const [bank,head,date,description,credit,debit] of [
 ['SBI','Txn Date|Value Date|Description|Ref No./Cheque No.|Debit|Credit|Balance','Txn Date','Description','Credit','Debit'],
 ['HDFC','Date|Narration|Chq./Ref.No.|Value Dt|Withdrawal Amt.|Deposit Amt.|Closing Balance','Date','Narration','Deposit Amt.','Withdrawal Amt.'],
 ['ICICI','S No.|Value Date|Transaction Date|Cheque Number|Transaction Remarks|Withdrawal Amount (INR)|Deposit Amount (INR)|Balance (INR)','Transaction Date','Transaction Remarks','Deposit Amount (INR)','Withdrawal Amount (INR)'],
 ['Axis','Tran Date|Chq No|Particulars|Debit|Credit|Balance|Init. Br','Tran Date','Particulars','Credit','Debit']
]){
  test(bank+' style synthetic columns',()=>{
    const keys=head.split('|');
    const record=(title,cr,dr)=>keys.map(k=>({[date]:'20/12/2026',[description]:title,[credit]:cr,[debit]:dr}[k]??'90000'));
    const rows=parseTable([keys,record('Shop','3,499.20',''),record('Debit','','210'),record('Pending','50',''),record('Ambiguous','99','500')]);
    assert.deepEqual(rows.map(r=>r.amount),[349920]);
    assert.match(rows[0].description,/Shop/);
    const columns=(values)=>values.map((str,i)=>({str,x:i*95,width:52}));
    const result=pdfRows([columns(keys),columns(record('Shop','3,499.20','')),columns(record('Debit','','210')),columns(record('Conflict','90','25'))]);
    assert.deepEqual(result.map(r=>r.amount),[349920]);
  });
}
test('partial match beats unrelated full payment, near dates and duplicates',()=>{
  const row={description:'REF AB-1234',amount:300,date:'21/12/26'};
  const list=rankCredits([{...row,description:'AB-12345',amount:500},row,row,{...row,date:'01/01/24'}],'Atlas','AB1234',500,'2026-12-20');
  assert.deepEqual(list.map(x=>x.id),[1,3,0,2]);
  assert(list.at(-1).duplicate);
});
test('purchase amount stays separate and conflicting totals stay blank',()=>{
  const fields=invoiceFields('Seller: Atlas\nInvoice No: INV-33\nGrand Total INR 9,999');
  assert.deepEqual(fields,{seller:'Atlas',number:'INV-33',paid:'9999'});
  assert.equal(invoiceFields('Total INR 100\nGrand Total INR 200').paid,'');
});
