import {read,hosted} from '/shared/read.js';
import {saveTicket,createTicket,snapshotFor} from './tickets.js?v=3';
const due='http://127.0.0.1:4310';
const send=document.querySelector('#send'),cancel=document.querySelector('#cancel'),state=document.querySelector('#state');
const desk=document.querySelector('#desk');
let draft,waiting=false,snapshot=null;
const notify=type=>opener?.postMessage({type},due);
const deskURL=()=>'/?order='+encodeURIComponent(draft?.order||'R-104')+
  '&refund='+encodeURIComponent(draft?.refund||'RF-82');
function wireDesk(){
  if(!desk)return;
  if('href' in desk) desk.href=deskURL();
  else desk.onclick=()=>location.assign(deskURL());
}
if(hosted){
  const notice=document.createElement('p');
  notice.id='case-mode';
  notice.textContent='Hosted preview: sample tickets stay in this browser only, not a shared database.';
  state.before(notice);
}
cancel.onclick=()=>{notify('cancel');window.close()};
addEventListener('message',async e=>{
  if(!opener||e.source!==opener||e.origin!==due)return;
  if(e.data.type==='draft'&&!draft){
    draft=e.data;
    if(!hosted) snapshot=snapshotFor(draft.order||'R-104',draft.refund||'RF-82')
      .then(value=>({value}),error=>({error}));
    wireDesk();
    document.querySelector('#message').textContent=draft.message;
    document.querySelector('#evidence').textContent=draft.evidence;
    state.textContent=hosted?
      'Confirm to recheck both sources and store this sample ticket in this browser only.':
      'Confirm to recheck both sources and store this sample ticket on the local demo case server.';
    send.disabled=false;
  }
  if(!waiting||!['changed','verified'].includes(e.data.type))return;
  waiting=false;
  if(e.data.type==='changed'){
    state.textContent='Records changed or unavailable. Nothing submitted. Return to DUE and start over.';
    return;
  }
  cancel.disabled=true;
  try{
    let t;
    if(hosted){
      t=await saveTicket(draft.order||'R-104',draft.refund||'RF-82',existing=>existing||{
        id:'JS-'+crypto.randomUUID().slice(0,8).toUpperCase(),status:'Open',
        created:new Date().toISOString(),message:draft.message,evidence:draft.evidence
      });
    }else{
      const result=await snapshot;
      if(result?.error) throw result.error;
      const snap=result?.value;
      if(!snap) throw Object.assign(Error('Local sample snapshot unavailable'),{code:'snapshot_unavailable'});
      t=await createTicket(draft.order||'R-104',draft.refund||'RF-82',draft,snap);
    }
    state.textContent='Case '+t.id+' · '+t.status+'. The refund still needs verification.';
    send.hidden=cancel.hidden=true;
    document.querySelector('#desk').hidden=false;
    wireDesk();
    opener.postMessage({type:'receipt',id:t.id,status:t.status,created:t.created,updated:t.updated},due);
  }catch(error){
    if(error?.code==='stale_snapshot') state.textContent='Records changed since review. Nothing submitted. Return to DUE and start over.';
    else if(error?.code==='unknown_order'||error?.code==='not_overdue') state.textContent='This local demo store only accepts the overdue R-104 sample.';
    else if(error?.code==='snapshot_unavailable') state.textContent='Could not read local sample records. Nothing submitted. Return to DUE and retry.';
    else state.textContent='Check the support desk before retrying.';
    cancel.disabled=false;
  }
});
send.onclick=async()=>{
  waiting=true;send.disabled=true;
  const refund=draft?.refund||'RF-82';
  state.textContent='Rechecking both records…';if(hosted){
    try{
      const fresh=await read('http://127.0.0.1:4312','Ledger Bay','read_credits',{refund});
      if(fresh.refund!==refund) throw Error('Unknown refund');
      opener.postMessage({type:'verify',fresh},due);
    }catch{state.textContent='Could not check Ledger Bay. Allow popups and retry.';waiting=false;send.disabled=false;return}
  }else notify('verify');
  setTimeout(()=>{if(waiting){waiting=false;state.textContent='No response. Close this window and recheck in DUE.'}},27000);
};
cancel.disabled=false;
notify('ready');
