import {service} from './service.js';
import {money,orderData,check} from '/shared/v4.mjs';
import {paise} from './reader/statement.js';
const $=id=>document.getElementById(id);
let key='',busy=false;
function say(text){
  $('feedback').textContent=text;
  if(text)$('feedback').scrollIntoView({block:'nearest'});
}
async function run(fn){
  if(busy)return;
  busy=true;
  try{say('');await fn()}catch(e){say(e.message)}finally{busy=false}
}
function el(parent,tag,text){
  const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;
}
function button(parent,text,fn,style='secondary'){
  const b=el(parent,'button',text);b.type='button';b.className=style;b.onclick=()=>run(fn);
}
function hideLink(){$('privateInvoice').onclick=null;$('share').hidden=true;$('link').value=''}
function signOut(){
  key='';hideLink();$('newKey').value=$('secret').value=$('csv').value='';
  $('add').reset();$('orders').replaceChildren();$('counts').textContent='';
  for(const id of ['vault','workspace','logout'])$(id).hidden=true;
  $('auth').hidden=false;say('');
}
function invoice(row,token){
  const sheet=$('print');sheet.replaceChildren();
  el(sheet,'h1',row.merchant);el(sheet,'h2','Purchase invoice');
  el(sheet,'p','Seller: '+row.merchant+'\nInvoice No: '+row.order+'\nPurchase date: '+row.purchased);
  el(sheet,'h3','Grand Total INR '+(row.paid/100).toFixed(2));
  el(sheet,'p','Summary of the merchant’s order record. Retain the original tax invoice.');
  if(token){
    el(sheet,'p','Private DUE access. Keep this invoice confidential.');
    for(let i=0;i<4;i++)el(sheet,'div','DUE-'+(i+1)+': '+token.slice(i*16,i*16+16));
  }
  document.body.classList.add('printing');
  window.print();
}
window.onafterprint=()=>{document.body.classList.remove('printing');$('print').replaceChildren()};
function card(row){
  const box=el($('orders'),'article','');
  el(box,'small',row.status+' · '+(row.active?'Link active':'No active link'));
  el(box,'h3',row.merchant+' · '+row.order);
  el(box,'strong',money(row.promised)+' refund · due '+row.due);
  el(box,'p',row.reference+' · Paid '+money(row.paid)+' on '+row.purchased);
  async function update(action,extra={}){
    hideLink();
    const result=await service(action,key,{order:row.order,version:row.version,...extra});
    await refresh();
    if(result.token){
      $('link').value='http://127.0.0.1:4310/connected.html#'+result.token;
      $('privateInvoice').onclick=()=>invoice(row,result.token);
      $('share').hidden=false;$('share').scrollIntoView({block:'center'});
    }
  }
  if(row.status==='Draft')button(box,'Approve refund',()=>update('approve'),'');
  else{
    button(box,row.active?'Replace private link':'Create private link',()=>{
      if(!row.active||confirm('Disable the previous customer link and create a new one?'))return update('rotate');
    });
    if(row.active)button(box,'Revoke link',()=>update('revoke'));
  }
  button(box,'Print invoice',()=>invoice(row));
  button(box,'Delete order',()=>{if(confirm('Delete this order, link and any request?'))return update('delete')},'secondary danger');
  const t=row.ticket;
  if(!t)return;
  el(box,'h3','Support · '+t.status);
  el(box,'p',t.id+'\nCustomer reports '+money(t.gap)+' unmatched. The amounts below are customer selections.');
  el(box,'pre',t.credits.map(c=>c.date+'   '+money(c.amount)).join('\n')||'No matching credits reported.');
  const label=el(box,'label','Customer reply · Leave out personal and bank details');
  const reply=el(label,'textarea','');reply.value=t.reply||'';reply.maxLength=700;
  for(const status of ['Under review','Replied'])button(box,status==='Replied'?'Publish reply':'Mark under review',()=>update('reply',{status,reply:reply.value.trim()||(status==='Under review'?'We’re checking this refund.':'')}));
}
async function refresh(){
  const {orders}=await service('list',key);
  $('orders').replaceChildren();
  $('counts').textContent=orders.length+' orders · '+orders.filter(r=>r.ticket).length+' requests';
  $('entry').open=!orders.length;
  orders.forEach(card);
}
async function open(){
  await refresh();$('auth').hidden=$('vault').hidden=true;
  $('logout').hidden=$('workspace').hidden=false;$('secret').value=$('newKey').value='';
}
$('login').onclick=()=>run(async()=>{key=$('secret').value.trim();await open()});
$('create').onclick=()=>run(async()=>{
  key=(await service('create')).key;
  $('newKey').value=key;$('auth').hidden=true;$('vault').hidden=false;
});
$('saved').onclick=()=>run(open);
$('logout').onclick=()=>run(signOut);
$('hideLink').onclick=hideLink;
$('copyLink').onclick=async()=>{
  try{await navigator.clipboard.writeText($('link').value);say('Private link copied.')}catch{$('link').select()}
};
$('reload').onclick=()=>run(refresh);
$('closeAccount').onclick=()=>run(async()=>{
  if(confirm('Permanently delete this workspace and all its orders and requests?')){
    await service('close',key);signOut();
  }
});
async function save(raw){
  const orders=raw.map(r=>orderData({...r,paid:paise(r.paid),promised:paise(r.promised)}));
  await service('import',key,{orders});hideLink();$('add').reset();$('csv').value='';await refresh();
}
$('add').onsubmit=e=>{e.preventDefault();run(()=>save([Object.fromEntries(new FormData(e.target))]))};
$('upload').onclick=()=>run(async()=>{
  const file=$('csv').files[0];check(file&&file.size<=200000,'Choose a CSV up to 200 KB.');
  const {data,errors}=window.Papa.parse(await file.text(),{header:true,skipEmptyLines:'greedy',transformHeader:s=>s.trim().toLowerCase()});
  check(!errors.length,'Check the CSV headers and row lengths.');await save(data);
});
window.addEventListener('pagehide',signOut);

$('create').disabled=$('login').disabled=false;
