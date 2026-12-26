import {orderFor} from '/shared/scenarios.js';
import {hosted} from '/shared/read.js';
const DEFAULT='R-104';
const SESSION_KEY='juniper.case.session';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function pair(order=DEFAULT,refund){
  const record=orderFor(order);
  if(record.order!==order || (refund && record.refund!==refund)) throw Error('Unknown case');
  return record;
}
export function ticketKey(order=DEFAULT,refund){
  const record=pair(order,refund);
  return record.order===DEFAULT ?
    'juniper.case.'+record.order :
    'juniper.case.'+record.order+'.'+record.refund;
}
export function ticket(order=DEFAULT,refund){
  return JSON.parse(localStorage.getItem(ticketKey(order,refund))||'null');
}
export function saveTicket(order=DEFAULT,refund,change){
  if(typeof order==='function'){change=order;order=DEFAULT;refund=undefined;}
  else if(typeof refund==='function'){change=refund;refund=undefined;}
  const key=ticketKey(order,refund);
  return navigator.locks.request(key,()=>{
    const next=change(ticket(order,refund));
    if(next) localStorage.setItem(key,JSON.stringify(next));
    else localStorage.removeItem(key);
    return next;
  });
}
function sessionId(){
  let id=localStorage.getItem(SESSION_KEY);
  if(!UUID.test(id||'')){id=crypto.randomUUID();localStorage.setItem(SESSION_KEY,id);}
  return id;
}
async function caseAPI(payload){
  const response=await fetch('/api/demo/case',{
    method:'POST',cache:'no-store',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({session_id:sessionId(),...payload})
  });
  let data={};
  try{data=await response.json()}catch{}
  if(!response.ok){
    const error=new Error(data.error||'Case service unavailable');
    error.code=data.code;error.status=response.status;throw error;
  }
  return data;
}
function fromAPI(record){
  return record?{
    id:record.case_id,status:record.status,
    created:record.created_at,updated:record.updated_at,
    message:record.message,evidence:record.evidence,
    revision:record.revision,request_id:record.request_id,
    snapshot_digest:record.snapshot_digest
  }:null;
}
export function isHosted(){return hosted;}
export async function loadTicket(order=DEFAULT,refund){
  pair(order,refund);
  if(hosted) return ticket(order,refund);
  const data=await caseAPI({action:'read',order});
  return fromAPI(data.case);
}
export async function snapshotFor(order=DEFAULT,refund){
  pair(order,refund);
  const data=await caseAPI({action:'snapshot',order,...(refund?{refund}:{})});
  return data.snapshot;
}
export async function createTicket(order=DEFAULT,refund,fields,snapshot){
  pair(order,refund);
  const data=await caseAPI({
    action:'create',request_id:crypto.randomUUID(),order,
    ...(refund?{refund}:{}),message:fields.message,evidence:fields.evidence,
    ...(snapshot?.digest?{snapshot_digest:snapshot.digest}:{})
  });
  return fromAPI(data.case);
}
export async function updateTicketStatus(order=DEFAULT,refund,caseId,newStatus,expectedRevision){
  pair(order,refund);
  const data=await caseAPI({
    action:'update',order,case_id:caseId,
    new_status:newStatus,expected_revision:expectedRevision
  });
  return fromAPI(data.case);
}
export async function resetTicket(order=DEFAULT,refund){
  pair(order,refund);
  await caseAPI({action:'reset',order});
}
