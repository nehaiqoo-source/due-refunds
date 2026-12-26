import {money} from '/shared/reconcile.js';
import {validateCustom} from '/shared/scenarios.js';

const form=document.querySelector('#calculator');
const result=form.querySelector('output');
function amount(name){
  const raw=form.elements.namedItem(name).value.trim();
  if(!/^\d{1,8}(\.\d{1,2})?$/.test(raw))throw Error('Enter rupees with up to two decimal places.');
  const [whole,fraction='']=raw.split('.');
  return Number(whole)*100+Number(fraction.padEnd(2,'0'));
}
form.addEventListener('input',()=>{result.textContent=''});
form.addEventListener('reset',()=>{result.textContent=''});
form.onsubmit=event=>{
  event.preventDefault();
  try{
    const paise=amount('promised'),settled=amount('received'),pending=amount('pending');
    if(!paise||settled+pending>paise)throw Error('Check the amounts. The promise must be positive and cover all credits.');
    const link={refund:'RF-0',destination:'sample',currency:'INR'};
    const dueISO=form.elements.namedItem('due').value;
    const asOf=form.elements.namedItem('asof').value;
    const t=validateCustom({...link,paise,dueISO},{...link,asOf,complete:true,credits:[
      {id:'posted',paise:settled,status:'settled'},{id:'pending',paise:pending,status:'pending'}
    ].filter(c=>c.paise>0)});
    result.textContent=t.title+'\n'+money(settled)+' settled · '+money(pending)+' pending · '+money(t.gap)+' unaccounted for';
  }catch(error){result.textContent=error.message}
};

import {parseEvidenceReport,EVIDENCE_LIMITS} from '/shared/evidence.js';
const upload=document.querySelector('#verify input');
const status=document.querySelector('#verify [role=status]');
upload.onchange=async()=>{
  const file=upload.files[0];
  status.textContent='';
  if(!file)return;
  if(file.size>EVIDENCE_LIMITS.maxReportBytes){
    status.textContent='The file exceeds the 200 KB report limit.';
    return;
  }
  try{
    const report=parseEvidenceReport(await file.text());
    if(file!==upload.files[0])return;
    status.textContent='Records match · '+report.facts.promise.order+' · '+report.comparison.title+
      '\n'+report.events.length+' recorded events checked. Snapshot from '+report.facts.ledger.asOf+'.';
  }catch{
    if(file===upload.files[0])status.textContent='Check failed. The file is invalid or its figures disagree with the included records.';
  }
};
