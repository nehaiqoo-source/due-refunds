import {ticket,saveTicket} from './tickets.js';
const view=document.querySelector('#case'),ack=document.querySelector('#ack'),clear=document.querySelector('#clear');
function render(){
  const t=ticket();
  view.style.whiteSpace='pre-wrap';
  view.style.overflowWrap='anywhere';
  view.textContent=t?[t.id+' · '+t.status,t.message,t.evidence].join('\n\n'):'No ticket for R-104.';
  ack.hidden=!t||t.status!=='Open';
  clear.hidden=!t;
}
ack.onclick=async()=>{
  await saveTicket(t=>t&&{...t,status:'Under review',updated:new Date().toISOString()});
  render();
};
clear.onclick=async()=>{
  if(confirm('Remove this browser’s sample support ticket?')) await saveTicket(()=>null);
  render();
};
addEventListener('storage',render);
render();
