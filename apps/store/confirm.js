import {read,hosted} from '/shared/read.js';
import {saveTicket} from './tickets.js';
const due='http://127.0.0.1:4310';
const send=document.querySelector('#send'),cancel=document.querySelector('#cancel'),state=document.querySelector('#state');
let draft,waiting=false;
const notify=type=>opener?.postMessage({type},due);
cancel.onclick=()=>{notify('cancel');window.close()};
addEventListener('message',async e=>{
  if(!opener||e.source!==opener||e.origin!==due)return;
  if(e.data.type==='draft'&&!draft){
    draft=e.data;
    document.querySelector('#message').textContent=draft.message;
    document.querySelector('#evidence').textContent=draft.evidence;
    state.textContent='Confirm to recheck both sources and store this sample ticket in this browser.';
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
    const t=await saveTicket(existing=>existing||{
      id:'JS-'+crypto.randomUUID().slice(0,8).toUpperCase(),status:'Open',
      created:new Date().toISOString(),message:draft.message,evidence:draft.evidence
    });
    state.textContent='Case '+t.id+' · '+t.status+'. The refund still needs verification.';
    send.hidden=cancel.hidden=true;
    document.querySelector('#desk').hidden=false;
    opener.postMessage({type:'receipt',id:t.id,status:t.status,created:t.created,updated:t.updated},due);
  }catch{state.textContent='Check the support desk before retrying.';cancel.disabled=false}
});
send.onclick=async()=>{
  waiting=true;send.disabled=true;
  state.textContent='Rechecking both records…';if(hosted){
    try{
      const fresh=await read('http://127.0.0.1:4312','Ledger Bay','read_credits',{refund:draft.refund});
      opener.postMessage({type:'verify',fresh},due);
    }catch{state.textContent='Could not check Ledger Bay. Allow popups and retry.';waiting=false;send.disabled=false;return}
  }else notify('verify');
  setTimeout(()=>{if(waiting){waiting=false;state.textContent='No response. Close this window and recheck in DUE.'}},27000);
};
cancel.disabled=false;
notify('ready');
