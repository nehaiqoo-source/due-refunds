import {activity} from './activity.js?v=2';
import {money} from '/shared/reconcile.js';
const host=document.querySelector('#case');
const evidenceHost=document.createElement('div');
evidenceHost.id='evidence';
evidenceHost.className='evidence-panel';
evidenceHost.setAttribute('role','region');
evidenceHost.setAttribute('aria-label','Refund evidence');
evidenceHost.hidden=true;
host.after(evidenceHost);
const store='http://127.0.0.1:4311';
let active;
export function clearCase(){
  active?.abort();
  active=new AbortController();
  host.replaceChildren();
  evidenceHost.replaceChildren();
  evidenceHost.hidden=true;
}
function renderEvidence(info,r){
  evidenceHost.replaceChildren();
  if(!info?.report||typeof info.json!=='string'){
    evidenceHost.hidden=true;
    return;
  }
  evidenceHost.hidden=false;
  const {report}=info;
  const heading=document.createElement('h2');
  heading.textContent='Evidence report';
  const status=document.createElement('p');
  status.id='evidence-status';
  status.className='evidence-status';
  status.setAttribute('role','status');
  status.setAttribute('aria-live','polite');
  status.tabIndex=0;
  status.textContent='This report is locally verifiable: independently recomputed from the included promise and ledger records. It is not a signed bank receipt.';
  const meta=document.createElement('p');
  meta.className='evidence-meta';
  meta.textContent='Order '+report.facts.promise.order+' · Refund '+report.facts.promise.refund+
    ' · Case '+report.scope+' · '+report.events.length+' recorded events';
  const download=document.createElement('button');
  download.type='button';
  download.className='evidence-download';
  download.textContent='Download evidence JSON';
  download.setAttribute('aria-describedby',status.id);
  download.onclick=()=>{
    const url=URL.createObjectURL(new Blob([info.json],{type:'application/json'}));
    const link=document.createElement('a');
    link.href=url;
    link.download='due-evidence-'+report.facts.promise.order+'.json';
    link.hidden=true;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    status.textContent='Downloaded evidence JSON for '+report.facts.promise.order+
      '. This report is locally verifiable and not a signed bank receipt.';
    activity('Evidence JSON downloaded',undefined,{detail:report.scope+' · '+report.facts.promise.order});
  };
  evidenceHost.append(heading,status,meta,download);
}
function add(tag,text){
  const el=document.createElement(tag);
  el.textContent=text;
  host.append(el);
  return el;
}
function button(title,fn){
  const el=add('button',title);
  el.onclick=fn;
  return el;
}
function link(title,url){
  const a=add('a',title);a.href=url;a.target='_blank';a.rel='noopener';
}
export function present(r,data,t,recheck,start,evidenceInfo,onReturn){
  clearCase();
  const signal=active.signal;
  const showEvidence=()=>renderEvidence(evidenceInfo,r);
  const deduction='originalPaise' in r ?
    'Original '+money(r.originalPaise)+' − '+money(r.deductionPaise)+' ('+r.deductionReason+') = '+money(r.paise) : null;
  const evidence=[
    'Order '+r.order+' · Refund '+r.refund,
    'Juniper Supply · '+money(r.paise)+' due '+r.dueISO,
    ...(deduction?[deduction]:[]),
    'Ledger Bay · '+data.asOf+' · '+money(t.settled)+' settled · '+money(t.pending)+' pending',
    ...t.rows.map(c=>c.id+' · '+c.status+' · '+money(c.paise)),
    'Unaccounted for · '+money(t.gap)
  ].join('\n');
  function track(ticket){
    clearCase();
    showEvidence();
    activity(ticket.id+' · '+ticket.status);
    add('h2',ticket.id+' · '+ticket.status);
    add('p','Submitted '+new Date(ticket.created).toLocaleString()+
      (ticket.updated?'\nUnder review '+new Date(ticket.updated).toLocaleString():'')+
      (t.gap||t.pending?'\nPayment remains outstanding.':'\nBoth records now match. The store manages ticket closure separately.'));
    link('View support desk',store+'/?order='+encodeURIComponent(r.order)+'&refund='+encodeURIComponent(r.refund));
    add('span',' · ');
    link('Open demo ledger','http://127.0.0.1:4312');
    add('br','');
    button('Recheck refund',start);
    if(!t.gap&&!t.pending)return;
    const note=add('p','Allow one automatic check when you return to this tab. Juniper will receive '+r.order+' and Ledger Bay will receive '+r.refund+'.');
    note.setAttribute('role','status');
    let armed=false,away=false;
    const toggle=button('Allow one recheck on return',()=>{
      armed=!armed;
      away=false;
      toggle.textContent=armed?'Cancel automatic check':'Allow one recheck on return';
      note.textContent=armed?'Switch to the ledger and come back. DUE will recheck both records once.':'Automatic check cancelled. No further requests scheduled.';
    });
    document.addEventListener('visibilitychange',()=>{
      if(!armed)return;
      if(document.hidden){away=true;return}
      if(!away)return;
      armed=false;
      activity('Rechecking both approved records on return');
      onReturn();
    },{signal:active.signal});
  }
  if(r.ticket){track(r.ticket);return}
  showEvidence();
  if(!t.overdue||!t.gap)return;
  button('Verify my case',()=>{
    host.replaceChildren();
    activity('Reviewed matching records');
    add('h2','Evidence for '+r.order);
    add('p','Refund reference, currency and destination match. Each credit ID counts once.');
    add('p',evidence);
    button('Review support request',draft);
    button('Cancel',start);
  });
  function draft(){
    host.replaceChildren();
    add('h2','To Juniper Supply support');
    const text=add('textarea','');
    text.setAttribute('aria-label','Support message');
    text.maxLength=900;text.rows=6;
    text.value='Please trace the missing '+money(t.gap)+' for refund '+r.refund+'. You promised '+money(r.paise)+' by '+r.dueISO+'. Ledger Bay shows '+money(t.settled)+' settled and '+money(t.pending)+' pending. Can you confirm when the balance will arrive?';
    add('p','Attached summary\n'+evidence);
    add('p','Only this message and summary go to Juniper. Confirm on the store site to refresh both records and submit.');
    const note=add('p','');
    const original=text.value;
    const rewrite=button('Suggest wording with local AI',async()=>{
      rewrite.disabled=true;
      review.disabled=true;
      const before=text.value;
      note.textContent='Drafting a closing question with local Qwen…';
      try{
        // Only the request for a closing sentence reaches the model.
        const response=await fetch('http://127.0.0.1:11434/api/generate',{
          method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(15000),
          body:JSON.stringify({partial:t.settled>0,model:'qwen2.5:1.5b',stream:false,
            prompt:'Write only one short polite question asking customer support to trace the remaining refund and give an expected arrival date. No numbers, placeholders or greeting.'})
        });
        const question=(await response.json()).response.split(/(?<=\?)/)[0].trim().replace(/^Hello, /i,'').replace(/^./,c=>c.toUpperCase()).replace(/^[“"]|[”"]$/g,'');
        if(!/^[A-Za-z ,’'-]{15,250}\?$/.test(question)||!/refund|balance/i.test(question)) throw Error();
        if(text.value!==before || before!==original) throw Error();
        text.value=original.slice(0,original.lastIndexOf('Can you'))+question;
        note.textContent='Review the suggested wording before continuing.';
      }catch{note.textContent='Your original wording was kept. You can edit it directly.'}
      finally{review.disabled=false;}
    });
    text.oninput=()=>{rewrite.disabled=text.value!==original};
    const review=button('Review on Juniper',()=>{
      if(!text.value.trim()){note.textContent='Enter a message first.';return}
      const popup=window.open(store+'/confirm.html','_blank','popup,width=600,height=820');
      if(!popup){note.textContent='Allow the store popup to continue.';return}
      text.readOnly=true;review.disabled=true;rewrite.disabled=true;
      note.textContent='Waiting for confirmation on Juniper Supply…';
      let verifying=false;
      function cleanup(){
        clearInterval(watch);
        removeEventListener('message',receive);
      }
      const watch=setInterval(()=>{
        if(popup.closed){
          cleanup();
          note.textContent=verifying?'Check the support desk before retrying.':'Window closed. No confirmation received.';
          if(!verifying){text.readOnly=false;review.disabled=false}
        }
      },400);
      signal.addEventListener('abort',cleanup,{once:true});
      async function receive(e){
        if(e.origin!==store||e.source!==popup)return;
        if(e.data.type==='ready')popup.postMessage({type:'draft',message:text.value.trim(),evidence,order:r.order,refund:r.refund},store);
        if(e.data.type==='cancel'){
          cleanup();note.textContent='Cancelled. Nothing submitted.';text.readOnly=false;review.disabled=false;
        }
        if(e.data.type==='verify'&&!verifying){
          verifying=true;
          let ok=false;
          try{ok=await recheck(e.data.fresh)}catch{ok=false}
          if(signal.aborted||popup.closed)return;
          popup.postMessage({type:ok?'verified':'changed'},store);
          if(!ok)note.textContent='Records changed or unavailable. Start over to refresh.';
        }
        if(e.data.type==='receipt'&&verifying){cleanup();track(e.data)}
      }
      addEventListener('message',receive);
    });
    button('Cancel',start);
  }
}
