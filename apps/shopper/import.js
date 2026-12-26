import {extract} from './extract.js';
const $=id=>document.getElementById(id);
const box=$('message'),file=$('mail'),notice=$('notice'),form=$('calculator');
let revision=0,imported=false;
function discardSuggestions(){
  if(!imported)return;
  form.reset();
  for(const input of form.querySelectorAll('input'))input.value='';
  imported=false;
}
function clear(){
  revision++;
  box.value=file.value=notice.textContent='';
  discardSuggestions();
}
$('forget').onclick=clear;
$('example').onclick=()=>{
  clear();
  box.value='Your refund of ₹4,999 was approved.\nExpected by 17 Dec 2026.\nAlready credited: INR 3,499.\nPending: ₹0';
  box.focus();
};
box.oninput=()=>{discardSuggestions();revision++;file.value=notice.textContent=''};
file.onchange=async()=>{
  const source=file.files[0];
  if(!source)return;
  discardSuggestions();
  const token=++revision;
  box.value='';
  notice.textContent='Reading locally…';
  try{
    if(source.size>1000000||!/[.](txt|eml)$/i.test(source.name))throw Error();
    let text;
    if(/\.eml$/i.test(source.name)){
      const {default:Mail}=await import('./mime/postal-mime.js');
      const {htmlToText}=await import('./mime/text-format.js');
      const mail=await new Mail().parse(await source.arrayBuffer());
      text=mail.text||htmlToText(mail.html||'');
    }else text=await source.text();
    if(!text.trim()||text.length>30000||text.includes('\0'))throw Error();
    if(token!==revision)return;
    box.value=text;
    notice.textContent='Check the message, then extract the details.';
  }catch{
    if(token===revision)notice.textContent='Could not read this file. Paste up to 30,000 characters of receipt text instead.';
  }
};
$('extract').onclick=()=>{
  const data=extract(box.value);
  if(!data.promised&&!data.pending&&!data.received){
    notice.textContent='No clear INR amount found. Put each amount on its own line with a label like “Refund approved”.';
    return;
  }
  imported=true;
  form.reset();
  for(const [key,value] of Object.entries(data))form.elements.namedItem(key).value=value;
  const now=new Date();
  form.elements.asof.value=new Date(+now-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
  $('custom').open=true;
  $('inbox').after($('custom'));
  notice.textContent='Review the suggestions below. The local classifier can make mistakes. Fill in missing fields and enter 0 only if you know there was no credit.';
  notice.scrollIntoView({block:'start'});
};
for(const id of ['example','extract','mail'])$(id).disabled=false;
