const view=document.querySelector('#route');
const [store,left,due,right,ledger,note]=view.children;
const started=new Map();
function mark(node,title,state){
  node.className=state;
  node.querySelector('span').textContent=title;
}
export function resetRoute(){
  started.clear();
  mark(store,'Store','');
  mark(ledger,'Payment','');
  mark(due,'Ready','');
  left.className=right.className='';
  note.textContent='Waiting for permission';
}
export function route(action,status,detail,amount){
  const first=action==='read_promise';
  const peer=first?store:ledger;
  const wire=first?left:right;
  const busy=status==='Requesting'||status==='Direct lookup';
  const state=busy?'busy':status==='Checked'?'ok':'stopped';
  if(status==='Requesting')started.set(action,performance.now());
  wire.className=state;
  mark(peer,amount?amount+(first?' promised':' settled'):status,state);
  mark(due,busy?'Reading':state==='ok'?(first?'Promise read':'Compared'):'Stopped',state);
  const elapsed=started.has(action)?Math.round(performance.now()-started.get(action)):null;
  note.textContent=detail+(!busy&&elapsed!==null?' · '+elapsed+' ms':'');
  if(!busy)started.delete(action);
}
