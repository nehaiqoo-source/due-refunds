import {route,resetRoute} from './route.js?v=2';
import {activity} from './activity.js?v=2';
import {present,clearCase} from './case.js?v=2';
import {read,hosted} from '/shared/read.js';
import {graphRead} from '/shared/graph-read.js';
import {money,compare,dateOK} from '/shared/reconcile.js';
import {listScenarios} from '/shared/scenarios.js';
import {
  validatePromiseRecord,
  validateLedgerRecord,
  validateEvidenceFacts,
  createEvidenceCollection,
  recordConsent,
  recordRead,
  createEvidenceReport,
  recomputeEvidenceReport,
  serializeEvidenceReport,
  createSnapshot,
  snapshotChanged
} from '/shared/evidence.js';
const store='http://127.0.0.1:4311', ledger='http://127.0.0.1:4312';
const result=document.querySelector('#result'), label=document.querySelector('#label');
const allow=document.querySelector('#allow'), deny=document.querySelector('#deny');
const summary=document.querySelector('#summary'), pick=document.querySelector('#scenario');
const ref=document.querySelector('.order .ref'), assistantCopy=document.querySelector('#assistant-copy');
const query=document.querySelector('#query');
const scenarios=listScenarios();
for(const s of scenarios){
  const option=document.createElement('option');
  option.value=s.id;option.textContent=s.orderId+' · '+s.name;
  pick.append(option);
}
const requestedOrder=new URLSearchParams(location.search).get('order');
let promise,current=scenarios.find(s=>s.orderId===requestedOrder)||scenarios[0],seq=0,scope,collection,promiseRecord;
const actor='shopper';
const calculation=r=>money(r.originalPaise)+' − '+money(r.deductionPaise)+' ('+r.deductionReason+') = '+money(r.paise);
const observedAt=()=>new Date().toISOString();
function logEvent(event){
  const promiseAction=event.request.action==='read_promise';
  const action=promiseAction?'promise':'credits';
  const id=promiseAction?event.request.order:event.request.refund;
  const parts=[event.origin,event.request.action,id];
  if(event.kind==='read'&&event.sourceRecordIds){
    if(promiseAction) parts.push(event.sourceRecordIds.refund);
    else parts.push(event.sourceRecordIds.creditIds.join(', ')||'no credit IDs');
  }
  parts.push(event.observedAt);
  const title=event.kind==='consent'
    ? 'Consent '+event.decision+' · '+action
    : 'Read '+action+' '+event.outcome;
  activity(title,undefined,{observedAt:event.observedAt,detail:parts.join(' · ')});
}
function consentEvent(decision,request){
  const origin=request.action==='read_promise'?store:ledger;
  try{
    collection=recordConsent(collection,{scope,observedAt:observedAt(),actor,origin,request,decision});
    logEvent(collection.events[collection.events.length-1]);
  }catch{
    // Keep the tested UI flow even if an event cannot be recorded.
  }
}
function readEvent(request,outcome,record,amount){
  showReceipt(request,outcome,amount,record);
  const origin=request.action==='read_promise'?store:ledger;
  route(request.action,outcome==='succeeded'?'Checked':'Failed',
    (request.order?'Juniper Supply':'Ledger Bay')+' → DUE · '+(request.order||request.refund)+' · '+outcome+' · '+readMode,amount);
  const input={scope,observedAt:observedAt(),actor,origin,request,outcome};
  if(outcome==='succeeded') input.result=record;
  try{
    collection=recordRead(collection,input);
    logEvent(collection.events[collection.events.length-1]);
  }catch{
    // Keep the tested UI flow even if an event cannot be recorded.
  }
}
const receipts=document.querySelector('#reads');
let readMode,receiptId;
function showReceipt(request,outcome,amount,record){
  const first=request.action==='read_promise';
  const line=document.createElement('div');
  const source=document.createElement('a');
  source.href=first?store+'/?order='+encodeURIComponent(request.order):ledger+'/?refund='+encodeURIComponent(request.refund);
  source.target='_blank';
  source.rel='noopener';
  source.textContent=(first?'Juniper Supply':'Ledger Bay')+' ↗';
  const detail=document.createElement('span');
  detail.textContent=request.action+' · '+(request.order||request.refund);
  const value=document.createElement('b');
  value.textContent=outcome==='succeeded'?amount+(first?' promised · '+record.refund:' settled'):'Unavailable';
  const mode=document.createElement('span');
  mode.textContent=readMode+(receiptId?' · '+String(receiptId).slice(-8):'');
  line.append(source,detail,value,mode);
  receipts.append(line);
}
async function approvedRead(origin,brand,action,args,token){
  receiptId=null;
  readMode='Browser graph';
  route(action,"Requesting" ,"DUE → "+brand+" · "+(args.order||args.refund));
  const id=args.order||args.refund;
  const question=action==='read_promise'?'What refund was promised for '+id+'?':'Check credits for '+id;
  try{
    const outcome=await graphRead({origin,action,args,question});
    if(token===seq)receiptId=outcome.observations[0].receipt.requestId;
    if(token===seq) activity('Browser graph read succeeded',undefined,{observedAt:observedAt(),detail:brand+' · '+id+' · '+outcome.observations[0].receipt.requestId});
    return outcome.record;
  }catch{
    if(token!==seq) throw Error('Request replaced');
    readMode='Direct lookup';
    route(action,'Direct lookup','Graph unavailable · DUE → '+brand);
    activity('Graph did not verify a record; direct lookup fallback',undefined,{observedAt:observedAt(),detail:brand+' · '+id});
    return read(origin,brand,action,args);
  }
}
function validPromise(r,order){
  if(r.order!==order||!Number.isSafeInteger(r.paise)||r.paise<=0||!/^RF-\d+$/.test(r.refund)||
    r.currency!=='INR'||!r.destination||!dateOK(r.dueISO)) return false;
  if(!('originalPaise' in r || 'deductionPaise' in r)) return true;
  return Number.isSafeInteger(r.originalPaise)&&Number.isSafeInteger(r.deductionPaise)&&
    r.deductionPaise>=0&&typeof r.deductionReason==='string'&&r.deductionReason.trim()&&
    r.originalPaise-r.deductionPaise===r.paise;
}
function choose(){
  current=scenarios.find(s=>s.id===pick.value)||scenarios[0];
  ref.textContent='Order '+current.orderId;
  assistantCopy.textContent='Ask the store about order '+current.orderId+'. '+
    (hosted?'Questions use the hosted classifier.':'Questions use the local MiniLM classifier.');
  query.value='What refund was promised for '+current.orderId+'?';
}
function show(title,detail,next='Start over',decline=''){
  const step=!promise?1:summary.childElementCount>2?3:2;
  document.body.classList.toggle('started',Boolean(promise));
  activity(title,step);
  label.textContent=title;
  result.textContent=detail;
  allow.textContent=next;
  allow.setAttribute('aria-label',next);
  deny.disabled=false;
  deny.hidden=!decline;
  deny.textContent=decline;
  allow.disabled=false;
}
function start(){
  receipts.replaceChildren();
  resetRoute();
  seq++;
  clearCase();
  delete document.body.dataset.state;
  promise=null;
  promiseRecord=null;
  scope=crypto.randomUUID();
  collection=createEvidenceCollection(scope);
  summary.replaceChildren();
  show('Check the store’s promise','Send order '+current.orderId+' to Juniper Supply ('+store+') to read the refund amount, reference and due date.','Allow lookup','Decline');
}
function row(key,value){
  const line=document.createElement('div');
  for(const text of [key,value]){
    const cell=document.createElement('span');cell.textContent=text;line.append(cell);
  }
  summary.append(line);
}

pick.value=current.id;
choose();
pick.onchange=()=>{choose();start();};
start();
deny.onclick=()=>{
  if(deny.hidden)return;
  const request=promise
    ? {action:'read_credits',refund:promise.refund}
    : {action:'read_promise',order:current.orderId};
  route(request.action,'Declined','No request sent');
  consentEvent('denied',request);
  promise ?
    show('Payment not checked','Ledger Bay received no request. The store record alone cannot confirm receipt.') :
    show('Lookup declined','No request was sent to the store.');
};
allow.onclick=lookup;
async function lookup(){
  if(deny.hidden) return start();
  allow.disabled=true;
  deny.hidden=true;
  const token=seq, chosen=current;
  result.textContent=promise?'Checking Ledger Bay…':'Checking Juniper Supply…';
  if(!promise){
    const request={action:'read_promise',order:chosen.orderId};
    consentEvent('allowed',request);
    let r;
    try{
      r=await approvedRead(store,'Juniper Supply','read_promise',{order:chosen.orderId},token);
      if(token!==seq)return;
      if(!validPromise(r,chosen.orderId)) throw Error('Invalid promise');
      const clean=validatePromiseRecord(r);
      promiseRecord=clean;
      readEvent(request,'succeeded',clean,money(r.paise));
    }catch{
      if(token!==seq)return;
      readEvent(request,'failed');
      show('Unable to verify the promise','Check the store connection and try again.');
      return;
    }
    promise=r;
    row('Juniper Supply','originalPaise' in r?calculation(r):money(r.paise));
    row('Promised by',r.dueISO);
    show(money(r.paise)+' promised','The store says “'+r.status+'”.'+
      ('originalPaise' in r?' '+calculation(r)+'.':'')+
      ' Share only '+r.refund+' with Ledger Bay ('+ledger+') to check matching credits.','Allow payment lookup','Decline');
    return;
  }
  const p=promise;
  const request={action:'read_credits',refund:p.refund};
  consentEvent('allowed',request);
  let data,t,ledgerRecord,facts;
  try{
    data=await approvedRead(ledger,'Ledger Bay','read_credits',{refund:p.refund},token);
    if(token!==seq)return;
    if(data.refund!==p.refund) throw Error('Invalid credits');
    t=compare(p,data);
    ledgerRecord=validateLedgerRecord(data);
    facts=validateEvidenceFacts({promise:promiseRecord,ledger:ledgerRecord});
    readEvent(request,'succeeded',ledgerRecord,money(t.settled));
  }catch{
    if(token!==seq)return;
    readEvent(request,data&&data.complete===false?'unavailable':'failed');
    clearCase();
    show('Payment not verified','Ledger Bay was unavailable or the records did not match. No shortfall was calculated.');
    return;
  }
  let evidence;
  try{
    const created=createEvidenceReport({
      collection,
      promise:facts.promise,
      ledger:facts.ledger
    });
    const report=recomputeEvidenceReport(created);
    evidence={report,json:serializeEvidenceReport(report)};
  }catch{
    clearCase();
    show('Payment not verified','Ledger Bay was unavailable or the records did not match. No shortfall was calculated.');
    return;
  }
  row('Settled',money(t.settled));
  row('Pending',money(t.pending));
  row(t.overdue?'Missing':'Still due',money(t.gap));
  for(const credit of t.rows) row(credit.id+' · '+credit.status,money(credit.paise));
  document.body.dataset.state=t.gap&&t.overdue?'missing':!t.gap&&!t.pending?'matched':'waiting';
  const snapshot=createSnapshot({promise:p,ledger:data});
  present(p,data,t,async(confirmed)=>{
    if(token!==seq)return false;
    const cur=await read(store,'Juniper Supply','read_promise',{order:p.order},false);
    if(token!==seq || cur.ticket || cur.refund!==data.refund)return false;
    const fresh=hosted?confirmed:await read(ledger,'Ledger Bay','read_credits',{refund:data.refund});
    if(token!==seq)return false;
    return !snapshotChanged(snapshot,createSnapshot({promise:cur,ledger:fresh}));
  },start,evidence,async()=>{
    if(seq!==token)return;
    start();
    const refresh=seq;
    await lookup();
    if(seq===refresh && promise && promise.refund===p.refund && !deny.hidden)await lookup();
  });
  show(t.title,'Ledger Bay · '+data.refund+' · '+data.destination+' · As of '+data.asOf+
    (t.pending?'\nPending credits are excluded from the gap.':''));
};
