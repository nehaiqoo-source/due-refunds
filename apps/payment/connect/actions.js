import {serveActionBridge} from '/runtime/action-transport.js';
import {readStatement} from '/reader/files.js';
import {dayValue,rankCredits} from '/reader/statement.js';
import {money,evidenceFor,dateOK,idOK,amountOK,check} from '/shared/v4.mjs';
const $=id=>document.getElementById(id);
let batches=[],request,resolveRead,job;
const selected=new Map();
function update(){
  $('agree').checked=false;$('share').disabled=true;
  $('warning').textContent='';
  $('subtotal').textContent=money([...selected.values()].reduce((s,r)=>s+r.amount,0))+' selected';
  $('chosen').textContent=[...selected.values()].map(r=>r.date+' · '+money(r.amount)).join('\n');
}
function render(){
  selected.clear();$('none').checked=false;$('filter').value='';update();
  $('history').replaceChildren();$('rows').replaceChildren();
  const data=[];
  batches.forEach(({file,rows},i)=>{
    const b=document.createElement('button');
    b.className='secondary';b.textContent='Remove '+file+' ('+rows.length+')';
    b.onclick=()=>{if(!job){batches.splice(i,1);$('status').textContent='';render()}};
    $('history').append(b);
    for(const row of rows)data.push({...row,batch:i+1});
  });
  const list=rankCredits(data,request?.merchant||'',request?.reference||'',request?.promised||0,request?.due||'');
  $('review').hidden=!list.length;
  $('outgoing').hidden=!request;
  const duplicates=list.filter(r=>r.duplicate).length;
  $('stats').textContent=list.length+' possible credits · '+duplicates+' possible duplicates';
  const groups=new Map();
  for(const {row,why,signature} of list){
    const day=new Date(dayValue(row.date)*86400000).toISOString().slice(0,10);
    const before=request&&day<request.purchased;
    const label=document.createElement('label'),box=document.createElement('input');
    box.type='checkbox';box.disabled=!!before;label.className='check';
    if(!groups.has(signature))groups.set(signature,[]);
    groups.get(signature).push(box);
    box.onchange=()=>{
      if(box.checked){
        for(const other of groups.get(signature))if(other!==box)other.checked=false;
        selected.set(signature,{date:day,amount:row.amount});
      }else selected.delete(signature);
      $('none').checked=false;update();
    };
    const text=document.createElement('span'),amount=document.createElement('b');
    text.textContent=[before?'Before purchase':why,day,'File '+row.batch].filter(Boolean).join(' · ')+'\n'+row.description;
    amount.textContent=money(row.amount);
    label.append(box,text,amount);$('rows').append(label);
  }
}
$('filter').oninput=()=>{
  for(const el of $('rows').children)el.hidden=!el.textContent.toLowerCase().includes($('filter').value.trim().toLowerCase());
};
$('files').onchange=async()=>{
  const files=[...$('files').files];$('files').value='';
  if(!files.length||job)return;
  const ctrl=job=new AbortController();
  $('status').textContent='Reading locally…';$('files').disabled=true;
  $('review').hidden=true;update();
  try{
    check(files.length+batches.length<=5);
    const additions=[];
    for(const file of files){
      const rows=await readStatement(file,ctrl.signal);
      ctrl.signal.throwIfAborted();
      check(rows.length>0&&rows.length<=2000);
      additions.push({file:file.name,rows});
    }
    batches.push(...additions);
    $('status').textContent='Files stay in this window. DUE won’t see the statement or descriptions.';
  }catch{if(!ctrl.signal.aborted)$('status').textContent='No new files added. Check the file format, password and credit columns. Limit each file to 2,000 credits.'}
  finally{if(job===ctrl){job=null;$('files').disabled=false;render()}}
};
function clear(){
  job?.abort();job=null;batches=[];$('status').textContent='';$('files').disabled=false;render();
}
$('clearFiles').onclick=clear;
window.addEventListener('pagehide',clear);
$('none').onchange=()=>{
  selected.clear();for(const box of $('rows').querySelectorAll('input'))box.checked=false;
  update();
};
$('agree').onchange=()=>{$('share').disabled=!$('agree').checked};
$('share').onclick=()=>{
  try{
    check(resolveRead&&request&&!job&&batches.length&&$('agree').checked);
    check(selected.size||$('none').checked,'Select a credit or confirm that none matched.');
    const {credits}=evidenceFor(request,[...selected.values()]);
    resolveRead({reference:request.reference,credits});resolveRead=null;clear();
  }catch(e){$('warning').textContent=e.message}
};
$('cancel').onclick=()=>{clear();window.close()};
export function registerActions(actions){
  actions.register({
    name:'review_credits',availability:'top-level',effect:'read',callerOrigins:['http://127.0.0.1:4310'],
    description:'Review selected INR credits with the account holder.',
    inputSchema:{type:'object',additionalProperties:false,required:['merchant','reference','purchased','due','promised'],properties:{
      merchant:{type:'string',maxLength:70},reference:{type:'string'},purchased:{type:'string'},due:{type:'string'},promised:{type:'integer'}}},
    execute(args){
      check(!request&&dateOK(args.purchased)&&dateOK(args.due)&&idOK(args.reference)&&amountOK(args.promised));
      request=args;
      $('request').textContent='DUE requests credits for '+args.merchant+' · '+args.reference+' · '+money(args.promised)+'. Review within three minutes. Only dates and amounts you approve will leave this window.';
      $('cancel').hidden=false;$('files').disabled=false;render();
      return new Promise(resolve=>{resolveRead=resolve});
    }
  });
}
if(window.opener)serveActionBridge().catch(()=>{$('status').textContent='Could not connect. Restart from DUE.'});
else $('files').disabled=false;
