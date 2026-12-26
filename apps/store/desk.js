import {loadTicket,updateTicketStatus,resetTicket,isHosted} from './tickets.js?v=3';
const view=document.querySelector('#case'),ack=document.querySelector('#ack'),clear=document.querySelector('#clear');
const query=new URLSearchParams(location.search);
const order=query.get('order')||'R-104', refund=query.get('refund')||undefined;
const guest=isHosted()&&location.hash.startsWith('#review=');
const share=document.createElement('button'),note=document.createElement('p');
share.textContent='Copy review link';
clear.after(share,note);
let current,busy=false;
async function render(change){
  if(busy)return;
  busy=true;
  ack.disabled=clear.disabled=share.disabled=true;
  try{
    if(change)await change();
    const t=await loadTicket(order,refund);
    current=t;
    view.style.whiteSpace='pre-wrap';
    view.style.overflowWrap='anywhere';
    view.textContent=t?[t.id+' · '+t.status,t.message,t.evidence].join('\n\n'):
      guest?'This review link is no longer active.':'No ticket for '+order+'.';
    ack.hidden=!t||t.status!=='Open';
    clear.hidden=!t||guest;
    share.hidden=!t?.reviewKey||guest;
    note.textContent=guest?'Review access only. You can read this request and mark it under review.':
      !share.hidden?'Anyone with this link can read this ticket and mark it under review. Resetting the case revokes the link.':'';
  }catch{
    note.textContent='Could not refresh the case. Reload to retry.';
  }finally{
    busy=false;
    ack.disabled=clear.disabled=share.disabled=false;
  }
}
share.onclick=async()=>{
  const url=new URL(location.href);
  url.hash='review='+current.reviewKey;
  try{await navigator.clipboard.writeText(url.href);note.textContent='Review link copied. Share only with your reviewer.'}
  catch{prompt('Copy this private review link',url.href)}
};
ack.onclick=()=>render(()=>updateTicketStatus(order,refund,current.id,'Under review',current.revision));
clear.onclick=()=>{
  if(confirm('Reset the sample case and revoke its review link?'))render(()=>resetTicket(order,refund));
};
ack.hidden=clear.hidden=share.hidden=true;
addEventListener('focus',()=>render());
addEventListener('hashchange',()=>location.reload());
render();
