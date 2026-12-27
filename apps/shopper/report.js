export async function makeReport(data){
  await import('./mime/report-lib.js');
  const {PDFDocument,StandardFonts,rgb}=window.PDFLib;
  const pdf=await PDFDocument.create();
  pdf.setTitle('DUE | Refund review');
  const regular=await pdf.embedFont(StandardFonts.Helvetica);
  const bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink=rgb(.09,.09,.09),gold=rgb(.95,.82,.6),gray=rgb(.32,.33,.34),line=rgb(.87,.85,.81);
  const amount=n=>'INR '+(n/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
  let page,y;
  function text(value,x,top,size=11,font=regular,color=ink){
    page.drawText(String(value),{x,y:842-top,size,font,color});
  }
  function start(){
    page=pdf.addPage([595,842]);
    page.drawRectangle({x:0,y:752,width:595,height:90,color:ink});
    text('DUE.',42,55,26,bold,gold);
    text(data.timeline?'REFUND SUPPORT':'REFUND REVIEW',150,51,11,bold,gold);
    text(data.reviewedOn,476,51,12,regular,gold);
    y=124;
    text('Based on entries you selected. This report cannot confirm a bank payment.',42,793,10,regular,gray);
    text('Page '+pdf.getPageCount(),510,793,10,bold,gray);
  }
  function heading(label){
    text(label,42,y,11,bold,gray);
    y+=11;
    page.drawLine({start:{x:42,y:842-y},end:{x:553,y:842-y},color:line});
    y+=22;
  }
  async function row(label,value){
    const x=label?169:42,width=label?380:505;
    text(label,42,y,11,regular,gray);
    if(!/^[ -~]+$/.test(value)){
      const canvas=document.createElement('canvas');
      canvas.width=1152;canvas.height=60;
      const ctx=canvas.getContext('2d');
      ctx.font='bold 34px sans-serif';ctx.fillText(value,0,42,1152);
      const image=await pdf.embedPng(canvas.toDataURL());
      page.drawImage(image,{x,y:842-y-6,width,height:20});
    }else{
      const size=Math.min(12,width/bold.widthOfTextAtSize(value,1));
      text(value,x,y,size,label?bold:regular);
    }
    y+=26;
  }
  start();
  text('Amount unmatched',42,132,13,regular,gray);
  text(amount(data.unmatchedPaise),42,175,33,bold);
  y=221;
  heading('REFUND CONFIRMATION');
  await row('Merchant',data.merchant);
  await row('Reference',data.reference||'Not provided');
  await row('Due date',data.due||'Not provided');
  await row('Promised',amount(data.promisedPaise));
  await row('Selected credits',amount(data.selectedPaise));
  if(data.invoice){
    y+=14;
    heading('PURCHASE  /  FOR CONTEXT ONLY');
    await row('Seller',data.invoice.seller||(data.timeline?'Withheld':'Not provided'));
    await row('Bill or order',data.invoice.number||(data.timeline?'Withheld':'Not provided'));
    await row('Purchase total',data.invoice.paidPaise?amount(data.invoice.paidPaise):'Not provided');
  }
  function credits(){
    heading('SELECTED CREDITS');
    text('Statement date',42,y,10,bold,gray);
    text('Source',229,y,10,bold,gray);
    text('Amount',401,y,10,bold,gray);
    y+=22;
  }
  y+=13;credits();
  if(!data.credits.length)text('No matching credit selected.',42,y);
  for(const entry of data.credits){
    if(y>746){start();credits()}
    text(entry.date,42,y);
    text((data.connected?'Selection ':entry.page?'Page '+entry.page+' / line ':'Row ')+entry.line,229,y);
    text(amount(entry.amountPaise),401,y,11,bold);
    y+=22;
  }
  if(data.timeline){
    start();
    heading('LETTER TO MERCHANT SUPPORT');
    for(const paragraph of data.messages.detailed.split('\n')){
      let line='';
      for(const word of paragraph.split(' ')){
        const next=line?line+' '+word:word;
        if(regular.widthOfTextAtSize(next.replace(/[^ -~]/g,'M'),12)>485){
          await row('',line);
          line=word;
        }else line=next;
      }
      if(line)await row('',line);
      else y+=8;
    }
    y+=16;
    function timelineHeader(){
      heading('REFUND TIMELINE');
      text('Date',42,y,10,bold,gray);
      text('Event',174,y,10,bold,gray);
      text('Details',325,y,10,bold,gray);
      y+=23;
    }
    timelineHeader();
    for(const item of data.timeline){
      if(y>746){start();timelineHeader()}
      text(item.date,42,y);
      text(item.event,174,y);
      text(item.detail,325,y,10,bold);
      y+=22;
    }
  }
  return pdf.save();
}
