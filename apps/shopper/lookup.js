import {activity} from './activity.js';
import {present,clearCase} from './case.js';
import {ActionBridgeClient} from '/runtime/action-transport.js';
import {money,compare,dateOK} from '/shared/reconcile.js';
const store='http://127.0.0.1:4311', ledger='http://127.0.0.1:4312';
const result=document.querySelector('#result'), label=document.querySelector('#label');
const allow=document.querySelector('#allow'), deny=document.querySelector('#deny');
const summary=document.querySelector('#summary');
let promise;
function show(title,detail,next='Start over',decline=''){
  const step=!promise?1:summary.childElementCount>2?3:2;
  document.body.classList.toggle('started',Boolean(promise));
  activity(title,step);
  label.textContent=title;
  result.textContent=detail;
  allow.textContent=next;
  allow.setAttribute('aria-label',next);
  deny.hidden=!decline;
  deny.textContent=decline;
  allow.disabled=false;
}
function start(){
  clearCase();
  delete document.body.dataset.state;
  promise=null;
  summary.replaceChildren();
  show('Check the store’s promise','Send order R-104 to Juniper Supply ('+store+') to read the refund amount, reference and due date.','Allow lookup','Decline');
}
function row(key,value){
  const line=document.createElement('div');
  for(const text of [key,value]){
    const cell=document.createElement('span');cell.textContent=text;line.append(cell);
  }
  summary.append(line);
}
async function read(origin,brand,name,args){
  const client=new ActionBridgeClient(origin+'/bridge/action-bridge.html',brand);
  const timeout=setTimeout(()=>client.dispose(),12000);
  try{
    await client.connect();
    const catalog=await client.request('catalog');
    if(!catalog.some(a=>a.name===name && a.effect==='read')) throw Error('Read unavailable');
    return await client.request('execute',{name,args,requestId:crypto.randomUUID()});
  }finally{clearTimeout(timeout);client.dispose()}
}
start();
deny.onclick=()=>promise ?
  show('Payment not checked','Ledger Bay received no request. The store record alone cannot confirm receipt.') :
  show('Lookup declined','No request was sent to the store.');
allow.onclick=async()=>{
  if(deny.hidden) return start();
  allow.disabled=true;
  deny.hidden=true;
  result.textContent=promise?'Checking Ledger Bay…':'Checking Juniper Supply…';
  try{
    if(!promise){
      const r=await read(store,'Juniper Supply','read_promise',{order:'R-104'});
      if(r.order!=='R-104'||!Number.isSafeInteger(r.paise)||r.paise<=0||!/^RF-\d+$/.test(r.refund)||
        r.currency!=='INR'||!r.destination||!dateOK(r.dueISO)) throw Error('Invalid promise');
      promise=r;
      row('Juniper Supply',money(r.paise));
      row('Promised by',r.dueISO);
      show(money(r.paise)+' promised','The store says “'+r.status+'”. Share only '+r.refund+' with Ledger Bay ('+ledger+') to check matching credits.','Allow payment lookup','Decline');
      return;
    }
    const data=await read(ledger,'Ledger Bay','read_credits',{refund:promise.refund});
    const t=compare(promise,data);
    row('Settled',money(t.settled));
    row('Pending',money(t.pending));
    row(t.overdue?'Missing':'Still due',money(t.gap));
    for(const credit of t.rows) row(credit.id+' · '+credit.status,money(credit.paise));
    document.body.dataset.state=t.gap&&t.overdue?'missing':!t.gap&&!t.pending?'matched':'waiting';
    const snapshot=JSON.stringify([promise,data]);
    present(promise,data,t,async()=>{
      const current=await read(store,'Juniper Supply','read_promise',{order:'R-104'});
      if(current.ticket || current.refund!==data.refund)return false;
      const fresh=await read(ledger,'Ledger Bay','read_credits',{refund:data.refund});
      return JSON.stringify([current,fresh])===snapshot;
    },start);
    show(t.title,'Ledger Bay · '+data.refund+' · '+data.destination+' · As of '+data.asOf+
      (t.pending?'\nPending credits are excluded from the gap.':''));
  }catch{
    if(promise) show('Payment not verified','Ledger Bay was unavailable or the records did not match. No shortfall was calculated.');
    else show('Unable to verify the promise','Check the store connection and try again.');
  }
};
