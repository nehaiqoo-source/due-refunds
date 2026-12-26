import {Engine} from '/runtime/engine.js';
import {DeadlineClock} from '/runtime/runner.js';
import {RemoteRegistry} from '/runtime/remote.js';

import {listScenarios} from '/shared/scenarios.js';
import {money,totals} from '/shared/reconcile.js';
const payment=location.port==='4312';
const hosted=location.hostname.endsWith('.vercel.app');
const store='http://127.0.0.1:4311';
const remote=!payment && location.origin!==store;
const panel=document.querySelector('#assistant');
const output=panel.querySelector('output');
const button=panel.querySelector('button');
const input=panel.querySelector('input');
const scenarios=listScenarios();
const allowed=scenarios.map(s=>payment?s.refundId:s.orderId);

async function ask(question,order){
  const engine=new Engine();
  await engine.loadTop();
  let record;
  // Keep the model's choice of focus, but only render values from a successful read.
  const actions=engine.actions;
  const execute=actions.execute.bind(actions);
  actions.execute=async(plan,...args)=>{
    if(plan.length!==1 || plan[0].entry.name!==(payment?'read_credits':'read_promise') ||
       plan[0].args[payment?'refund':'order']!==order || plan[0].entry.effect!=='read')
      throw Error('Outside approved scope');
    const receipts=await execute(plan,...args);
    const receipt=receipts?.[0];
    if(receipt?.status==='succeeded' && receipt.result[payment?'refund':'order']===order) record=receipt.result;
    return receipts;
  };
  if(remote){
    // The visitor explicitly selects Juniper, so routing does not need a second model.
    const chain=[RemoteRegistry.keyOf(engine.top.base,engine.top.network.name)];
    const partner=await engine.resolveRemote(store+'/juniper',chain,null,engine.top.manifest);
    const composition={remoteCalls:1,peerCalls:new Map(),maxRemoteCalls:1,maxCallsPerPeer:1,
      agentCalls:0,maxAgentCalls:3,deadline:Date.now()+30000};
    composition.clock=new DeadlineClock(composition);
    try {await partner.invoke({user_message:{text:question}},{chain,composition});}
    finally {composition.clock.end();}
  } else if(payment){
    // A small model may finish without a tool call. Use the same authorized
    // action and never display the model's arithmetic or unverified text.
    try { await engine.run(question); }
    catch(error){ console.warn('Ledger agent unavailable',error); }
    if(!record){
      const entry=[...actions.entries.values()].find(a=>a.name==='read_credits');
      const plan=actions.prepare({kind:'action',action:entry.ref,arguments:{refund:order}});
      await actions.execute(plan,async()=>true,crypto.randomUUID());
      if(record) record={...record,direct:true};
    }
  } else await engine.run(question);
  if(!record && payment) return 'No verified credits available. Check the reference or retry.';
  if(!record) return 'No verified result. Try asking for the amount, due date or reference.';
  if(payment){
    const t=totals(record);
    const fields=['Settled '+money(t.settled),'Pending '+money(t.pending)];
    if(record.focus==='pending') fields.reverse();
    return (record.direct?'Direct ledger lookup · ':'Agent lookup · ')+record.refund+' · '+record.asOf+' · '+fields.join(' · ')+' · '+t.rows.map(r=>r.id).join(', ');
  }
  const values={
    amount:'Promised: ₹'+(record.paise/100).toLocaleString('en-IN'),
    date:'Due: '+record.due, reference:'Reference: '+record.refund, status:'Store: '+record.status
  };
  const keys=Object.keys(values).sort((a,b)=>Number(b===record.focus)-Number(a===record.focus));
  return keys.map(k=>values[k]).join('  ·  ')+'\nThis store record cannot confirm a bank credit.';
}

panel.onsubmit=async event=>{
  event.preventDefault();
  const question=input.value.trim();
  const ids=question.toUpperCase().match(/\bRF?-\d+\b/g)||[];
  if(ids.length!==1 || !allowed.includes(ids[0])){
    output.textContent='Only sample '+(payment?'refunds ':'orders ')+allowed.join(', ')+
      ' are available. Include one once in your question.';
    return;
  }
  button.disabled=true;
  output.textContent='Checking the record…';
  try {output.textContent=await ask(question,ids[0]);}
  catch(error){
    console.warn(error);
    output.textContent='Cannot verify this request. Check the store connection and '+
      (hosted?'hosted classifier.':'local MiniLM router.');
  } finally {button.disabled=false;}
};
