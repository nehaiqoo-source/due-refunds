import {prepareOrder} from './connected.js';
import {setupRecovery} from './recovery.js';
import {UnlockCancelled} from './pdf-access.js';
import {scan,invoiceFields} from './documents.js';
import {extract} from './extract.js';
import {paise,rankCredits,promiseDetails} from './statement.js';
import {email,readStatement} from './files.js';
const $=id=>document.getElementById(id);
const val=id=>$(id).value.trim();
const money=n=>'₹'+(n/100).toLocaleString('en-IN',{maximumFractionDigits:2});
const fields=['merchant','reference','amount','deadline'];
const setKit=setupRecovery();
let credits=[],report,mailSeq=0,bankSeq=0;
let mailJob,billJob,bankJob,suggestedSeller='';
const billKeys=['seller','number','paid'];
function progress(){
  const ready=val('merchant')&&paise(val('amount'));
  const step=report?3:!ready?0:credits.length?2:1;
  document.querySelectorAll('#steps li').forEach((li,i)=>{
    li.classList.toggle('done',i<step);
    if(i===step)li.setAttribute('aria-current','step');
    else li.removeAttribute('aria-current');
  });
}
function invalidate(){
  setKit(null);
  report=null;progress();
  $('report').hidden=true;
  $('confirmed').checked=false;
  $('draft').value=$('saved').textContent=$('summaryText').textContent=$('balance').textContent='';
}
function render(){
  invalidate();
  $('none').checked=false;
  $('rows').replaceChildren();
  $('review').hidden=!credits.length;
  const list=rankCredits(credits,val('merchant'),val('reference'),paise(val('amount')),val('deadline'));
  const groups=new Map();
  const likely=list.filter(x=>x.likely&&!x.duplicate).length;
  $('rank').textContent=likely?likely+' with a matching reference or merchant. Review before selecting.':'No reference or merchant match. An identical amount alone can be a coincidence.';
  for(const {row,id,why,signature} of list){
    const label=document.createElement('label'),box=document.createElement('input');
    box.type='checkbox';
    box.value=id;
    if(!groups.has(signature))groups.set(signature,[]);
    const group=groups.get(signature);
    group.push(box);
    if(group.length>1)$('rank').textContent='Possible duplicates found. You can select one entry from each identical group. Check the original before relying on the total.';
    box.onchange=()=>{
      invalidate();$('none').checked=false;
      if(box.checked)for(const other of group)if(other!==box)other.checked=false;
    };
    const detail=document.createElement('span'),sum=document.createElement('b');
    detail.textContent=[why,row.date,row.page?'Page '+row.page:'Row '+row.line].filter(Boolean).join(' · ')+'\n'+row.description;
    sum.textContent=money(row.amount);
    label.append(box,detail,sum);
    $('rows').append(label);
  }
}
function resetPromise(){
  suggestedSeller='';
  fields.forEach(id=>$(id).value='');
  $('hint').textContent='';
  render();
}
for(const id of fields)$(id).oninput=()=>{if(id==='merchant')suggestedSeller='';render()};
$('source').oninput=()=>{mailSeq++;mailJob?.abort();$('email').value='';resetPromise()};
$('email').onchange=async()=>{
  mailJob?.abort();
  mailJob=new AbortController();
  const file=$('email').files[0],seq=++mailSeq;
  resetPromise();
  $('source').value='';
  if(!file)return;
  $('hint').textContent='Reading email…';
  try{
    const text=/\.(txt|eml)$/i.test(file.name)?await email(file):
      await scan(file,msg=>{if(seq===mailSeq)$('hint').textContent=msg},mailJob.signal,'refund confirmation');
    if(seq!==mailSeq)return;
    if(!text.trim()||text.length>30000||text.includes('\0'))throw Error();
    $('source').value=text;
    $('hint').textContent='Check the message, then select Extract details.';
  }catch(error){
    if(seq!==mailSeq)return;
    if(error instanceof UnlockCancelled){$('email').value='';$('hint').textContent='Cancelled. Choose the confirmation again to retry.';return}
    $('hint').textContent='Couldn’t read this document. Paste the refund details or enter them manually.'}
};
$('extract').onclick=()=>{
  const text=val('source');
  if(!text){$('hint').textContent='Paste the message or choose a refund document first.';return}
  const {promised,due}=extract(text);
  const details={...promiseDetails(text),amount:promised,deadline:due};
  fields.forEach(id=>$(id).value=details[id]);
  $('hint').textContent='Check each suggestion against your refund confirmation. Fill in anything missing.';
  render();
};
$('statement').onchange=async()=>{
  bankJob?.abort();
  bankJob=new AbortController();
  const file=$('statement').files[0],seq=++bankSeq;
  credits=[];
  render();
  $('notice').textContent='';
  if(!file)return;
  $('notice').textContent='Reading your statement…';
  try{
    const rows=await readStatement(file,bankJob.signal);
    if(seq!==bankSeq)return;
    if(!rows.length||rows.length>2000)throw Error();
    credits=rows;
    $('notice').textContent='Possible credits found · '+rows.length+'. Some entries may be missing. Check the original statement before continuing.';
    render();
  }catch(error){
    if(seq!==bankSeq)return;
    if(error instanceof UnlockCancelled){$('statement').value='';$('notice').textContent='Cancelled. Choose the statement again to retry.';return}
    $('notice').textContent='Couldn’t identify usable credits. Try a smaller CSV with Date, Description and Credit columns. No balance was calculated.';
  }
};
$('none').onchange=()=>{
  invalidate();
  for(const input of $('rows').querySelectorAll('input'))input.checked=false;
};
$('confirmed').onchange=()=>{if(!$('confirmed').checked)invalidate()};
$('calculate').onclick=()=>{
  if(val('paid')&&!paise(val('paid'))){
    $('purchase').open=true;$('paid').focus();$('billStatus').textContent='Check the purchase total or leave it empty.';return;
  }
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

  $('pdfReport').hidden=$('download').hidden=gap<0;
  report=gap<0?null:{source:'User-selected statement entries. Not verified by a bank.',invoice:invoiceData(),currency:'INR',reviewedOn:today,merchant,reference,due,promisedPaise:promised,selectedPaise:received,unmatchedPaise:gap,credits:selected.map(({date,amount,line,page})=>({date,amountPaise:amount,line,page}))};
  progress();
  setKit(report);
  if(report?.invoice?.paidPaise&&report.invoice.paidPaise!==promised){
    $('summaryText').textContent+='\nThe purchase total was '+money(report.invoice.paidPaise)+'. We used the promised refund for this comparison.';
  }
  $('report').scrollIntoView();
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
  mailSeq++;bankSeq++;bankJob?.abort();mailJob?.abort();removeBill();
  credits=[];
  for(const id of ['source','email','statement'])$(id).value='';
  $('notice').textContent='';
  resetPromise();
}
$('wipe').onclick=()=>{wipe();window.scrollTo(0,0)};
window.addEventListener('pagehide',wipe);

$('email').disabled=false;
$('statement').disabled=false;

function invoiceData(){
  if(!billKeys.some(val))return undefined;
  return {seller:val('seller'),number:val('number'),paidPaise:paise(val('paid'))||null};
}
function routeOrder(connected,access=''){
  prepareOrder(connected?invoiceData():null,access);
  $('manual').hidden=$('steps').hidden=connected;
  $('unified').hidden=!connected;
  $('useLink').hidden=connected;
  $('route').textContent=connected?(access?'Private Juniper invoice found. Confirm the lookup to continue to Ledger Bay.':val('seller')?val('seller')+' · Paste your private DUE link or continue with documents.':'Juniper Supply · Ledger Bay'):'';
  if(connected)$('route').scrollIntoView({block:'center'});
}
$('useDocs').onclick=()=>routeOrder(false);
$('useLink').onclick=()=>routeOrder(true);
function clearSuggestion(){
  if(suggestedSeller&&val('merchant')===suggestedSeller)$('merchant').value='';
  suggestedSeller='';
}
function removeBill(){
  clearSuggestion();
  routeOrder(false);
  billJob?.abort();
  $('invoice').value=$('billStatus').textContent='';
  for(const id of billKeys)$(id).value='';
  invalidate();
}
$('removeBill').onclick=removeBill;
for(const id of billKeys)$(id).oninput=()=>{billJob?.abort();clearSuggestion();routeOrder(false);render()};
$('invoice').onchange=async()=>{
  clearSuggestion();
  routeOrder(false);
  const file=$('invoice').files[0];
  billJob?.abort();
  const job=billJob=new AbortController();
  for(const id of billKeys)$(id).value='';
  invalidate();
  if(!file)return;
  const status=msg=>{if(!job.signal.aborted)$('billStatus').textContent=msg};
  status('Reading your invoice…');
  try{
    const text=await scan(file,status,job.signal,'invoice');
    if(!text.trim())throw Error();
    if(job.signal.aborted)return;
    const fields=invoiceFields(text);
    const access=[1,2,3,4].map(i=>text.match(new RegExp('DUE-'+i+':\\s*([a-f0-9]{16})\\b'))?.[1]||'').join('');
    if(!fields.seller&&/\bJuniper Supply\b/i.test(text))fields.seller='Juniper Supply';
    for(const id of billKeys)$(id).value=fields[id];
    const connected=access.length===64||/^Juniper Supply$/i.test(fields.seller);
    if(connected)routeOrder(true,access);
    else if(fields.seller&&!val('merchant')){$('merchant').value=suggestedSeller=fields.seller;render()}
    invalidate();
    status(connected?'Check the seller and total before lookup.':invoiceData()?'Check these suggestions before continuing. Fill in any missing details.':'No clear invoice fields found. Enter the details below.');
  }catch(error){
    if(job.signal.aborted)return;
    if(error instanceof UnlockCancelled){$('invoice').value='';status('Cancelled. Choose the invoice again to retry.');return}
    status('Couldn’t read this bill. Try a clearer copy or enter the details yourself.');
  }
};
$('invoice').disabled=false;
$('pdfReport').onclick=async()=>{
  const data=report;
  if(!data)return;
  $('pdfReport').disabled=true;
  try{
    const {makeReport}=await import('./report.js?v=2');
    const bytes=await makeReport(data);
    if(data!==report)return;
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
    link.download='DUE-refund-review.pdf';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),3000);
  }catch{if(data===report)$('saved').textContent='Couldn’t create the PDF. Download the JSON report instead.'}
  finally{$('pdfReport').disabled=false}
};
progress();
