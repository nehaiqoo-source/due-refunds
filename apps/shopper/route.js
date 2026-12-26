const view=document.querySelector('#route');
const [store,left,due,right,ledger,note]=view.children;
function mark(node,title,state){
  node.className=state;
  node.querySelector('span').textContent=title;
}
export function resetRoute(){
  mark(store,'Store','');
  mark(ledger,'Payment','');
  mark(due,'Ready','');
  left.className=right.className='';
  note.textContent='Waiting for permission';
}
export function route(action,status,detail){
  const first=action==='read_promise';
  const peer=first?store:ledger;
  const wire=first?left:right;
  const state=['Requesting','Direct lookup'].includes(status)?'busy':status==='Checked'?'ok':'';
  wire.className=state;
  mark(peer,status,state);
  mark(due,state==='busy'?'Reading':state==='ok'?(first?'Promise read':'Compared'):'Stopped',state);
  note.textContent=detail;
}
