import {ActionBridgeClient,setActionWindowPrompt} from '/runtime/action-transport.js';
import {orderData,money,evidenceFor,check} from '/shared/v4.mjs';
const store='http://127.0.0.1:4311',ledger='http://127.0.0.1:4312';
const $=id=>document.getElementById(id);
const valid=key=>/^[a-f0-9]{64}$/.test(key);
let key=location.hash.slice(1),row,review,active,revision=0;
history.replaceState(null,'',location.pathname);
if(!valid(key))key='';
function showKey(){
  $('keyLabel').hidden=Boolean(key);
  $('intro').textContent=key?'Private link loaded. Keep the original link to reopen this order.':'Paste your private DUE link. An order number alone can’t open a record.';
}
showKey();
setActionWindowPrompt(({url})=>{
  const peer=window.open(url,'_blank','popup,width=820,height=850');
  if(!peer)throw Error('Allow popups, then try again.');
  return peer;
});
function log(text){
  const li=document.createElement('li');
  li.textContent=new Date().toLocaleTimeString()+' · '+text;
  $('activity').append(li);
}
function resetReview(){
  review=null;
  $('result').hidden=true;$('balance').textContent=$('math').textContent='';
}
function showOrder(data){
  orderData(data);
  check(data.status==='Approved'&&Number.isSafeInteger(data.version)&&data.active);
  if(row)check(data.order===row.order&&data.reference===row.reference);
  row=data;
  $('promise').hidden=$('second').hidden=false;
  $('start').hidden=true;
  $('read').textContent='Refresh order and reply';
  $('identity').textContent=data.merchant+' · '+data.order;
  $('promised').textContent=money(data.promised)+' promised';
  $('terms').textContent=data.reference+' · Due '+data.due+' · Purchase '+money(data.paid)+' on '+data.purchased;
  $('scope').textContent='Share '+data.merchant+', '+data.reference+', '+money(data.promised)+' and the purchase and due dates with Ledger Bay. Only credit dates and amounts you select will come back to DUE.';
  const t=data.ticket;
  $('ticket').hidden=!t;
  $('response').textContent=t?[t.id,t.status,'Reported gap '+money(t.gap),t.reply||'Waiting for the merchant to respond.'].join('\n'):'';
  $('submit').hidden=$('privacy').hidden=Boolean(t)||!review?.gap;
}
function buttons(busy){
  for(const id of ['read','ledger','submit','pdf'])$(id).disabled=busy;
}
async function call(origin,action,args,done){
  if(active)return;
  const seq=revision,merchant=origin===store;
  const client=new ActionBridgeClient(origin+'/connect/index.html',merchant?'Juniper Supply':'Ledger Bay');
  active=client;buttons(true);
  $('status').textContent=merchant?'Waiting for Juniper Supply…':'Review your credits in the Ledger Bay window within three minutes.';
  log('Requested '+action);
  try{
    await client.connect(true);
    const catalog=await client.request('catalog');
    check(catalog.some(item=>item.name===action&&item.effect===(action==='submit_request'?'write':'read')));
    const requestId=crypto.randomUUID();
    const value=await client.request('execute',{name:action,args,requestId});
    if(revision!==seq)return;
    $('status').textContent='';
    done(value);
    log(action+' completed · '+requestId.slice(-8));
  }catch{
    if(revision!==seq)return;
    log(action+' did not complete');
    $('status').textContent=action==='submit_request'?'No confirmation received. Refresh the order to check whether a ticket exists.':merchant?'Could not read the order. Check the link, allow popups and try again.':'No credits shared. Allow popups, then try again.';
    if(merchant&&action==='read_order'){clear();$('status').textContent='Order unavailable. Check your private link and allow popups before retrying.'}
    $('status').scrollIntoView({block:'nearest'});
  }finally{
    client.dispose();
    if(active===client){active=null;buttons(false)}
  }
}
$('read').onclick=()=>{
  if(!key){
    try{
      const link=new URL($('link').value.trim());
      check(link.origin===location.origin&&link.pathname==='/connected.html'&&valid(link.hash.slice(1)));
      key=link.hash.slice(1);$('link').value='';showKey();
    }catch{$('status').textContent='Paste the complete DUE link from your merchant.';return}
  }
  call(store,'read_order',{key},value=>{
    showOrder(value);
    $(value.ticket?'ticket':'promise').scrollIntoView({block:'center'});
  });
};
$('ledger').onclick=()=>{
  const {reference,merchant,promised,purchased,due}=row;
  resetReview();
  call(ledger,'review_credits',{reference,merchant,promised,purchased,due},value=>{
    check(value.reference===reference);
    review=evidenceFor(row,value.credits);
    const now=new Date();
    review.date=new Date(+now-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
    $('balance').textContent=review.gap?money(review.gap)+' unmatched'+(due<review.date?' after the due date':''):'Selected amounts match';
    $('math').textContent=[...review.credits.map(c=>c.date+' · '+money(c.amount)),money(promised)+' promised − '+money(review.total)+' selected = '+money(review.gap)].join('\n');
    $('result').hidden=false;
    $('submit').hidden=$('privacy').hidden=!review.gap||Boolean(row.ticket);
    $('result').scrollIntoView({block:'center'});
  });
};
$('submit').onclick=()=>{
  if(review?.gap&&!row.ticket)call(store,'submit_request',{key,order:row.order,version:row.version,credits:review.credits},value=>{
    showOrder(value);$('ticket').scrollIntoView({block:'center'});
  });
};
$('pdf').onclick=async()=>{
  const current=review;
  try{
    const {makeReport}=await import('./report.js?v=4');
    if(!current||current!==review)return;
    const bytes=await makeReport({merchant:row.merchant,reference:row.reference,due:row.due,reviewedOn:current.date,
      promisedPaise:row.promised,selectedPaise:current.total,unmatchedPaise:current.gap,
      credits:current.credits.map(({date,amount},i)=>({date,amountPaise:amount,line:i+1})),connected:true});
    if(current!==review)return;
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
    a.download='DUE-connected-review.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
  }catch{$('status').textContent='Could not prepare this PDF. Try again.'}
};
function clear(){
  revision++;active?.dispose();active=null;key='';row=null;resetReview();buttons(false);
  $('link').value='';showKey();
  $('start').hidden=false;
  for(const id of ['identity','promised','terms','scope','response','status','activity'])$(id).replaceChildren();
  $('read').textContent='Allow Juniper lookup';
  $('ticket').hidden=$('promise').hidden=$('second').hidden=true;
}
$('forget').onclick=clear;
window.addEventListener('pagehide',clear);
