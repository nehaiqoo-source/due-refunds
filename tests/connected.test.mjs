import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {connectedStore} from '../server/connected.mjs';
import {evidenceFor} from '../shared/v4.mjs';
const order={merchant:'Example shop',order:'ORDER-1',reference:'TEST-REF',paid:100000,promised:80000,purchased:'2026-12-01',due:'2026-12-22'};
function workspace(){
  const db=new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  return connectedStore((sql,args=[])=>db.prepare(sql.replace(/\$(\d+)/g,'?')).all(...Array.from(sql.matchAll(/\$(\d+)/g),m=>args[Number(m[1])-1])));
}
test('private approvals, workspace isolation, link rotation and deletion',async()=>{
  const api=workspace();
  const {key}=await api({action:'create'});
  const other=(await api({action:'create'})).key;
  await api({action:'import',key,orders:[order]});
  const approval={action:'approve',order:order.order,version:1,key};
  await assert.rejects(api({...approval,key:other}));
  const {token}=await api(approval);
  await assert.rejects(api({action:'list',key:token}));
  await assert.rejects(api({action:'read',key}));
  await assert.rejects(api(approval));
  assert.equal((await api({action:'read',key:token})).promised,80000);
  const renewed=await api({...approval,action:'rotate',version:2});
  await assert.rejects(api({action:'read',key:token}));
  await api({action:'close',key});
  await assert.rejects(api({action:'read',key:renewed.token}));
});
test('reject conflicting rows without partially importing an order',async()=>{
  const api=workspace(),{key}=await api({action:'create'});
  await assert.rejects(api({action:'import',key,orders:[order,order]}));
  assert.deepEqual(await api({action:'list',key}),{orders:[]});
});
test('server recalculates evidence, discards extra fields and prevents duplicate requests',async()=>{
  const api=workspace(),{key}=await api({action:'create'});
  await api({action:'import',key,orders:[{...order,customer:'excluded'}]});
  const {token}=await api({action:'approve',order:order.order,version:1,key});
  const body={action:'submit',key:token,order:order.order,version:2,credits:[{amount:30000,date:'2026-12-12',description:'excluded'}],gap:900000};
  const {row}=await api(body);
  assert.equal(row.ticket.gap,50000);
  assert(!JSON.stringify(row).includes('excluded'));
  await assert.rejects(api(body));
  await assert.rejects(api({...body,action:'reply',version:3,status:'Replied',reply:'test'}));
});
test('invalid dates, excessive amounts and earlier credits cannot be submitted',()=>{
  for(const item of [{date:'2026-12-03',amount:80001},{date:'2026-12-45',amount:30},{date:'2026-11-24',amount:40},{date:'2026-12-02',amount:-100}])assert.throws(()=>evidenceFor(order,[item]));
});
