import {extract} from './extract.js';
import {paise,matchReason,promiseDetails} from './statement.js';
import {email,readStatement} from './files.js';
const $=id=>document.getElementById(id);
const val=id=>$(id).value.trim();
const money=n=>'₹'+(n/100).toLocaleString('en-IN',{maximumFractionDigits:2});
const fields=['merchant','reference','amount','deadline'];
let credits=[],report,mailSeq=0,bankSeq=0;
function invalidate(){
  report=null;
  $('report').hidden=true;
  $('confirmed').checked=false;
  $('draft').value=$('saved').textContent=$('summaryText').textContent=$('balance').textContent='';
}
function render(){
  invalidate();
  $('none').checked=false;
  $('rows').replaceChildren();
  $('review').hidden=!credits.length;
  const order=['Reference match','Merchant match','Same amount',''];
  const list=credits.map((row,id)=>({row,id,why:matchReason(row,val('merchant'),val('reference'),paise(val('amount')))}));
  list.sort((a,b)=>order.indexOf(a.why)-order.indexOf(b.why));
  for(const {row,id,why} of list){
    const label=document.createElement('label'),box=document.createElement('input');
    box.type='checkbox';
    box.value=id;
    box.onchange=()=>{invalidate();$('none').checked=false};
    const detail=document.createElement('span'),sum=document.createElement('b');
    detail.textContent=[why,row.date,row.page?'Page '+row.page:'Row '+row.line].filter(Boolean).join(' · ')+'\n'+row.description;
    sum.textContent=money(row.amount);
    label.append(box,detail,sum);
    $('rows').append(label);
  }
}
function resetPromise(){
  fields.forEach(id=>$(id).value='');
  $('hint').textContent='';
  render();
}
for(const id of fields)$(id).oninput=render;
$('source').oninput=()=>{mailSeq++;$('email').value='';resetPromise()};
$('email').onchange=async()=>{
  const file=$('email').files[0],seq=++mailSeq;
  resetPromise();
  $('source').value='';
  if(!file)return;
  $('hint').textContent='Reading email…';
  try{
    const text=await email(file);
    if(seq!==mailSeq)return;
    if(!text.trim()||text.length>30000||text.includes('\0'))throw Error();
    $('source').value=text;
    $('hint').textContent='Check the message, then select Extract details.';
  }catch{if(seq===mailSeq)$('hint').textContent='Couldn’t read the message. Paste the refund details instead.'}
};
$('extract').onclick=()=>{
  const text=val('source');
  if(!text){$('hint').textContent='Paste a message or choose an email first.';return}
  const {promised,due}=extract(text);
  const details={...promiseDetails(text),amount:promised,deadline:due};
  fields.forEach(id=>$(id).value=details[id]);
  $('hint').textContent='Check each suggestion against your email. Fill in anything missing.';
  render();
};
$('statement').onchange=async()=>{
  const file=$('statement').files[0],seq=++bankSeq;
  credits=[];
  render();
  $('notice').textContent='';
  if(!file)return;
  $('notice').textContent='Reading your statement…';
  try{
    const rows=await readStatement(file);
    if(seq!==bankSeq)return;
    if(!rows.length||rows.length>2000)throw Error();
    credits=rows;
    $('notice').textContent='Possible credits found · '+rows.length+'. Some entries may be missing. Check the original statement before continuing.';
    render();
  }catch{
    if(seq===bankSeq)$('notice').textContent='Couldn’t identify usable credits. Try a smaller CSV with Date, Description and Credit columns. No balance was calculated.';
  }
};
$('none').onchange=()=>{
  invalidate();
  for(const input of $('rows').querySelectorAll('input'))input.checked=false;
};
$('confirmed').onchange=()=>{if(!$('confirmed').checked)invalidate()};
$('calculate').onclick=()=>{
  const merchant=val('merchant'),reference=val('reference'),promised=paise(val('amount')),due=val('deadline');
  if(!merchant||!promised){$('hint').textContent='Enter the merchant and a positive INR amount.';$(merchant?'amount':'merchant').focus();return}
  if(!$('confirmed').checked){$('notice').textContent='Review the credits and confirm the statement period first.';$('confirmed').focus();return}
  const selected=[...$('rows').querySelectorAll(':checked')].map(box=>credits[Number(box.value)]);
  if(!selected.length&&!$('none').checked){
    $('notice').textContent='Select matching credits or confirm that you found none.';
    $('notice').scrollIntoView();
    return;
  }
  const received=selected.reduce((n,row)=>n+row.amount,0);
  const gap=promised-received;
  const now=new Date(),today=new Date(+now-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
  const status=gap<0?'Check your selection':gap===0?'Amounts match':money(gap)+(due&&due<today?' unmatched after the due date':' still unmatched');
  $('report').hidden=false;
  $('balance').textContent=status;
  $('summaryText').textContent=merchant+' · '+money(promised)+' promised · '+money(received)+' selected'+(gap<0?'\nThe selected credits exceed the promise. Check for duplicates or unrelated payments.':'');
  $('letter').hidden=gap<=0;
  $('download').hidden=gap<0;
  $('draft').value=gap>0?'Hello '+merchant+',\n\nI’m checking a '+money(promised)+' refund'+(reference?' (reference '+reference+')':'')+(due?' due on '+due:'')+'. I could match '+money(received)+' in my statement. Could you confirm the status of the remaining '+money(gap)+' and share the payment reference?\n\nThank you.':'';
  report=gap<0?null:{source:'User-selected statement entries. Not verified by a bank.',currency:'INR',reviewedOn:today,merchant,reference,due,promisedPaise:promised,selectedPaise:received,unmatchedPaise:gap,credits:selected.map(({date,amount,line,page})=>({date,amountPaise:amount,line,page}))};
  $('report').scrollIntoView();
};
$('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText($('draft').value);$('saved').textContent='Message copied.'}
  catch{$('draft').select();$('saved').textContent='Copy the selected text using your device’s copy command.'}
};
$('download').onclick=()=>{
  if(!report)return;
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
  link.download='DUE-personal-review.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),2000);
};
function wipe(){
  mailSeq++;bankSeq++;
  credits=[];
  for(const id of ['source','email','statement'])$(id).value='';
  $('notice').textContent='';
  resetPromise();
}
$('wipe').onclick=()=>{wipe();window.scrollTo(0,0)};
window.addEventListener('pagehide',wipe);

$('email').disabled=false;
$('statement').disabled=false;
