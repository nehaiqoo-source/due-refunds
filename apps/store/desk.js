import {ticket,saveTicket,loadTicket,updateTicketStatus,resetTicket,isHosted} from './tickets.js?v=3';
const view=document.querySelector('#case'),ack=document.querySelector('#ack'),clear=document.querySelector('#clear');
const query=new URLSearchParams(location.search);
const order=query.get('order')||'R-104', refund=query.get('refund')||undefined;
const hosted=isHosted();
if(hosted){
  const notice=document.createElement('p');
  notice.id='case-mode';
  notice.textContent='Hosted preview: sample tickets stay in this browser only, not a shared database.';
  view.before(notice);
}
async function read(){
  try{return hosted?ticket(order,refund):await loadTicket(order,refund)}catch{return null}
}
async function render(){
  const t=await read();
  view.style.whiteSpace='pre-wrap';
  view.style.overflowWrap='anywhere';
  view.textContent=t?[t.id+' · '+t.status,t.message,t.evidence].join('\n\n'):'No ticket for '+order+'.';
  ack.hidden=!t||t.status!=='Open';
  clear.hidden=!t;
}
ack.onclick=async()=>{
  try{
    if(hosted){
      await saveTicket(order,refund,t=>t&&{...t,status:'Under review',updated:new Date().toISOString()});
    }else{
      const t=await read();
      if(t&&t.status==='Open') await updateTicketStatus(order,refund,t.id,'Under review',t.revision);
    }
  }catch{}
  await render();
};
clear.onclick=async()=>{
  if(confirm(hosted?'Remove this browser’s sample support ticket?':'Reset this local demo sample case?')){
    try{
      if(hosted) await saveTicket(order,refund,()=>null);
      else await resetTicket(order,refund);
    }catch{}
  }
  await render();
};
addEventListener('storage',()=>{if(hosted) render()});
if(!hosted) addEventListener('focus',()=>{render()});
render();
