import {totals} from '/shared/reconcile.js';
const key='demo.credit.RF-82';
export async function ledger(){
  const response=await fetch('/credits.json',{cache:'no-store'});
  if(!response.ok) throw Error('Ledger unavailable');
  const data=await response.json();
  totals(data);
  if(localStorage.getItem(key)==='posted' && data.refund==='RF-82'){
    data.credits.push({id:'C-18',paise:150000,status:'settled'});
    data.asOf='2026-12-20';
  }
  return data;
}
export function toggleCredit(button){
  const posted=localStorage.getItem(key)==='posted';
  button.textContent=posted?'Remove sample credit C-18':'Simulate ₹1,500 credit';
  button.onclick=()=>{
    if(posted) localStorage.removeItem(key);
    else localStorage.setItem(key,'posted');
    location.reload();
  };
}
