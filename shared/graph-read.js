import {Engine} from '../runtime/engine.js';
import {validatePromiseRecord,validateLedgerRecord} from './evidence.js';

// Loopback literals are rewritten for hosted builds by scripts/publish.mjs.
const STORE='http://127.0.0.1:4311';
const LEDGER='http://127.0.0.1:4312';
const TIME_LIMIT=30000;
const ROUTES={
  read_promise:{
    origin:STORE,network:'juniper',brand:'Juniper Supply',key:'order',
    id:/^R-\d{1,12}$/,refund:/^RF-\d{1,12}$/,focus:['amount','date','reference','status','summary']
  },
  read_credits:{
    origin:LEDGER,network:'ledger',brand:'Ledger Bay',key:'refund',
    id:/^RF-\d{1,12}$/,refund:null,focus:null
  }
};

const plain=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
function clone(value){
  const text=JSON.stringify(value);
  if(typeof text!=='string'||text.length>65536) throw Error('Read data exceeds the allowed size');
  return JSON.parse(text);
}
function checkArgs(route,args){
  if(!plain(args)) throw Error('Invalid read arguments');
  if(!Object.hasOwn(args,route.key)) throw Error('Missing exact read ID');
  const id=args[route.key];
  if(typeof id!=='string'||!route.id.test(id)) throw Error('Invalid read ID');
  for(const key of Object.keys(args)){
    if(key===route.key) continue;
    if(key!=='focus') throw Error('Unexpected read argument');
    const focus=args.focus;
    if(typeof focus!=='string'||!focus||focus.length>64) throw Error('Invalid read focus');
    if(route.focus&&!route.focus.includes(focus)) throw Error('Invalid read focus');
  }
  return {id,args:clone(args)};
}
function checkQuestion(question,id){
  if(typeof question!=='string') throw Error('Invalid question');
  const text=question.trim();
  if(!text||text.length>1000) throw Error('Invalid question');
  const ids=text.match(/\bRF?-\d+\b/g)||[];
  if(ids.length>1||(ids.length===1&&ids[0]!==id)) throw Error('Question ID does not match');
  return text;
}
function exactRequest(text,id){
  const ids=String(text??'').match(/\bRF?-\d+\b/g)||[];
  return ids.length===1&&ids[0]===id;
}
function allowConsent(info,route,id){
  if(!info||info.kind!=='network') return false;
  const url=new URL(route.origin);
  if(info.peerOrigin!==url.host&&info.peerOrigin!==url.origin) return false;
  if(info.peerLabel!==route.brand&&info.peerLabel!==route.network) return false;
  return exactRequest(info.requestText,id);
}

// Caller must obtain the visitor's explicit consent before invoking this.
// Resolves only after the top network's approved peer returns a validated read
// action receipt; otherwise throws, leaving any direct fallback to the caller.
export async function graphRead({origin,action,args,question}={}){
  if(typeof action!=='string'||!Object.hasOwn(ROUTES,action)) throw Error('Unknown read action');
  const route=ROUTES[action];
  if(origin!==route.origin) throw Error('Origin is not approved for this read');
  const {id}=checkArgs(route,args);
  const prompt=checkQuestion(question,id);

  const engine=new Engine();
  let closed=false,timer;
  let consentUsed=false,actionStarted=false,captured=null;
  engine.onActionConfirm=async()=>false;
  engine.onConsent=async info=>{
    if(closed||consentUsed||!allowConsent(info,route,id)) return 'decline';
    consentUsed=true;
    return 'allow';
  };

  const work=(async()=>{
    await engine.loadTop();
    if(closed) throw Error('Graph read stopped');
    const network=engine.top?.network;
    const ref=`${route.origin}/${route.network}`;
    const listed=(network?.config?.tools||[]).some(agent=>Array.isArray(agent?.tools)&&agent.tools.includes(ref));
    if(!network||!listed||network.classifyTool(ref).kind!=='remote') throw Error('Read graph is unavailable');

    const execute=engine.actions.execute.bind(engine.actions);
    engine.actions.execute=async(plan,confirm,invocationId)=>{
      if(closed||actionStarted) throw Error('Read already attempted or unavailable');
      actionStarted=true;
      if(!Array.isArray(plan)||plan.length!==1) throw Error('Exactly one read is allowed');
      const item=plan[0],entry=item?.entry;
      if(!entry||entry.name!==action||entry.effect!=='read'||entry.availability!=='bridge'||
         entry.base!==route.origin||entry.network!==route.network||
         entry.ref!==`${route.origin}/${route.network}#${action}`){
        throw Error('Action is outside the approved read');
      }
      let read;
      try{read=checkArgs(route,item.args);}
      catch{throw Error('Read arguments do not match');}
      if(read.id!==id) throw Error('Read ID does not match');
      const receipts=await execute(plan,confirm,invocationId);
      if(closed) throw Error('Graph read stopped');
      if(!Array.isArray(receipts)||receipts.length!==1) throw Error('No verified read receipt');
      const receipt=receipts[0];
      if(!receipt||receipt.status!=='succeeded'||receipt.action!==entry.ref||
         typeof receipt.requestId!=='string'||!receipt.requestId||!plain(receipt.result)){
        throw Error('No verified read receipt');
      }
      const record=clone(receipt.result);
      if(record[route.key]!==id) throw Error('Read result does not match the request');
      if(action==='read_promise'){
        const checked=validatePromiseRecord(record);
        if(checked.order!==id||!route.refund.test(checked.refund)) throw Error('Read result does not match the request');
      }else{
        const checked=validateLedgerRecord(record);
        if(checked.refund!==id) throw Error('Read result does not match the request');
      }
      captured={
        record,
        receipt:{action:receipt.action,requestId:receipt.requestId,status:receipt.status},
        args:read.args
      };
      return receipts;
    };

    let failure=null;
    try{await engine.run(prompt);}
    catch(error){failure=error;if(!captured) throw error;}
    if(closed) throw Error('Graph read stopped');
    if(!captured) throw failure||Error('No verified read receipt');
    const request={action};request[route.key]=id;
    return {
      record:clone(captured.record),
      method:'engine.run',
      observations:[{
        kind:'read',action,origin:route.origin,network:route.network,
        request,arguments:clone(captured.args),outcome:'succeeded',
        receipt:captured.receipt
      }]
    };
  })();

  const limit=new Promise((_,reject)=>{
    timer=setTimeout(()=>{closed=true;reject(Error('Graph read timed out'));},TIME_LIMIT);
  });
  try{return await Promise.race([work,limit]);}
  finally{closed=true;clearTimeout(timer);}
}
