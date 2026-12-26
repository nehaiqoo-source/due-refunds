import {dayValue} from './statement.js';

const money=n=>'INR '+(n/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
function ending(value){
  if(!/^[a-z0-9_/-]{5,80}$/i.test(value||''))return '';
  return 'ending '+value.slice(-4);
}
function name(value){
  return /^[\p{L}][\p{L} &.'’()-]{1,59}$/u.test(value||'')?value:'';
}

// Build a new object field by field. The kit never receives original files or bank descriptions.
export function recoveryKit(report,options={}){
  if(!report||report.unmatchedPaise<=0)return null;
  const merchant=options.names?name(report.merchant):'';
  const reference=options.ids?ending(report.reference):'';
  const invoice=options.purchase&&report.invoice?{
    seller:options.names?name(report.invoice.seller):'',
    number:options.ids?ending(report.invoice.number):'',
    paidPaise:report.invoice.paidPaise
  }:undefined;
  const ticket=ending(options.ticket);
  const promised=money(report.promisedPaise),selected=money(report.selectedPaise),gap=money(report.unmatchedPaise);
  const due=report.due?' due on '+report.due:'';
  const refund=reference?' (refund reference '+reference+')':'';
  const order=invoice?.number?' for the order or invoice '+invoice.number:'';
  const request=report.due&&report.due>=report.reviewedOn
    ?'Could you confirm when I should expect the rest?'
    :'Could you trace the remaining '+gap+' and share the ARN or payment reference if it has been issued?';
  const summary='I could match '+selected+' of the '+promised+' refund'+refund+'.';
  const messages={
    chat:summary+' '+gap+' remains unmatched. '+request,
    detailed:'Subject: Refund check'+order+' - '+gap+' unmatched\n\nHello '+(merchant?merchant+' support':'support team')+',\n\n'+
      'Your refund confirmation shows '+promised+due+refund+'. As of '+report.reviewedOn+
      ', I could match '+selected+' in my statement. That leaves '+gap+' unaccounted for.\n\n'+request+
      ' Please let me know if you need any other details.\n\nThank you.',
    follow:'Hello, I am following up on my refund'+(ticket?' (ticket '+ticket+')':'')+'. '+summary+
      ' Could you share an update on the remaining '+gap+' and the expected resolution date?'
  };
  const credits=report.credits.map(({date,amountPaise,line,page})=>({date:new Date(dayValue(date)*86400000).toISOString().slice(0,10),amountPaise,line,page}));
  const timeline=credits.map(c=>({date:c.date,event:'Selected credit',detail:money(c.amountPaise)}));
  if(report.due)timeline.push({date:report.due,event:'Promised due date',detail:promised});
  timeline.push({date:report.reviewedOn,event:'Review date',detail:gap+' unmatched'});
  timeline.sort((a,b)=>dayValue(a.date)-dayValue(b.date));
  return {merchant:merchant||'Withheld',reference:reference||'Withheld',due:report.due,reviewedOn:report.reviewedOn,
    promisedPaise:report.promisedPaise,selectedPaise:report.selectedPaise,unmatchedPaise:report.unmatchedPaise,
    invoice,credits,timeline,messages};
}

export function setupRecovery(){
  const $=id=>document.getElementById(id);
  let current,kit;
  const options=['names','ids','purchaseInfo'];
  function reset(){
    current=kit=null;
    $('recovery').hidden=true;
    $('letter').hidden=true;
    $('prepare').setAttribute('aria-expanded','false');
    for(const id of [...options,'consentKit'])$(id).checked=false;
    $('draft').value=$('ticket').value=$('preview').textContent=$('kitStatus').textContent='';
    $('format').value='detailed';
    lock();
  }
  function lock(){
    $('consentKit').checked=false;
    $('copy').disabled=$('kitPdf').disabled=true;
    $('kitStatus').textContent='';
  }
  function refresh(){
    if(!current)return;
    lock();
    kit=recoveryKit(current,{names:$('names').checked,ids:$('ids').checked,purchase:$('purchaseInfo').checked,ticket:$('ticket').value.trim()});
    const format=$('format').value;
    $('ticketBox').hidden=format!=='follow';
    $('draft').value=kit.messages[format];
    const lines=['Merchant · '+kit.merchant,'Refund reference · '+kit.reference,
      'Due date · '+(kit.due||'Not provided'),
      'Promised '+money(kit.promisedPaise)+' − selected '+money(kit.selectedPaise)+' = '+money(kit.unmatchedPaise)+' unmatched'];
    if(kit.invoice)lines.push('Purchase · '+(kit.invoice.seller||'Seller withheld')+' · '+(kit.invoice.number||'ID withheld')+' · '+(kit.invoice.paidPaise?money(kit.invoice.paidPaise):'Total unavailable'));
    lines.push('','Selected statement entries');
    if(!kit.credits.length)lines.push('No matching credit selected.');
    for(const c of kit.credits)lines.push([c.date,c.page?'Page '+c.page+' / line '+c.line:'Row '+c.line,money(c.amountPaise)].join(' · '));
    lines.push('','Refund timeline',...kit.timeline.map(t=>[t.date,t.event,t.detail].join(' · ')),'','Letter included in PDF',kit.messages.detailed);
    $('preview').textContent=lines.join('\n');
  }
  $('prepare').onclick=()=>{
    const open=$('recovery').hidden;
    $('recovery').hidden=!open;
    $('prepare').setAttribute('aria-expanded',String(open));
    if(open){refresh();$('recovery').scrollIntoView({block:'start'})}
    else lock();
  };
  for(const id of [...options,'format'])$(id).onchange=refresh;
  $('ticket').oninput=refresh;
  $('consentKit').onchange=()=>{$('copy').disabled=$('kitPdf').disabled=!$('consentKit').checked};
  $('copy').onclick=async()=>{
    if(!kit||!$('consentKit').checked)return;
    const active=kit;
    try{
      await navigator.clipboard.writeText($('draft').value);
      if(kit===active)$('kitStatus').textContent='Copied. Paste it into the merchant’s support form and edit it there.';
    }catch{if(kit===active){$('draft').select();$('kitStatus').textContent='Copy the selected message on your device.'}}
  };
  $('kitPdf').onclick=async()=>{
    const active=kit;
    if(!active||!$('consentKit').checked)return;
    $('kitPdf').disabled=true;
    try{
      const {makeReport}=await import('./report.js?v=2');
      const bytes=await makeReport(active);
      if(active!==kit||!$('consentKit').checked)return;
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
      link.download='DUE-refund-support.pdf';link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),3000);
      $('kitStatus').textContent='Open the downloaded PDF and check it before attaching it.';
    }catch{if(active===kit)$('kitStatus').textContent='The PDF couldn’t be created. You can still copy the message.'}
    finally{if(kit===active)$('kitPdf').disabled=!$('consentKit').checked}
  };
  return report=>{
    reset();
    if(!report||report.unmatchedPaise<=0)return;
    current=report;
    $('purchaseChoice').hidden=!report.invoice;
    $('letter').hidden=false;
  };
}
