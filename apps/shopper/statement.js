export function paise(value){
  const raw=String(value).trim().replace(/^(?:INR|₹|Rs\.?)\s*/i,'').replace(/\s*cr\.?$/i,'');
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d{1,2})?$/.test(raw))return 0;
  const [whole,frac='']=raw.replaceAll(',','').split('.');
  return whole.length<=9?Number(whole)*100+Number(frac.padEnd(2,'0')):0;
}
export function promiseDetails(text){
  const merchant=text.match(/^(?:merchant|store|seller|retailer)\s*[:=-]\s*([^\r\n]{2,80})/im)?.[1]
    ||text.match(/\b(?:from|at) +([A-Z][\w&.-]*(?: +[A-Z][\w&.-]*){0,3})/)?.[1];
  const reference=text.match(/\b(?:refund (?:ref(?:erence)?|id|number)|reference|arn|rrn|ref)\b(?:\s+(?:id|no\.?|number))?\s*[:#=-]?\s*([a-z0-9][\w/-]{3,79})/i)?.[1];
  return {merchant:merchant?.trim()||'',reference:reference||''};
}
const datePattern=/\b(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/. ](?:\d{1,2}|[A-Za-z]{3,9})[-/. ]\d{2,4})\b/;
const blocked=/\b(?:pending|reversed|reversal|failed|declined|cancelled|processing|USD|EUR|GBP)\b/i;
const key=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
export function matchReason(row,merchant,reference,total){
  const desc=key(row.description);
  if(key(reference).length>=4&&desc.includes(key(reference)))return 'Reference match';
  if(key(merchant).length>=3&&desc.includes(key(merchant)))return 'Merchant match';
  return row.amount===total?'Same amount':'';
}
export function parseTable(rows){
  const result=[];
  let schema;
  for(const [index,cells] of rows.entries()){
    const names=cells.map(key);
    const find=re=>names.findIndex(n=>re.test(n));
    const date=find(/^(?:transaction|txn|tran|posting|value)?date$/);
    const credit=find(/^(credit|deposit|cr)(?:s|amt|amount)?(?:inr|rs)?$|^amountcr$/);
    const amount=find(/^amount(?:inr|rs)?$/);
    const type=find(/^(?:type|crdr|drcr|transactiontype|debitcredit|creditdebit)$/);
    if(date>=0&&(credit>=0||amount>=0)){
      schema={date,credit,amount,type,desc:names.flatMap((n,i)=>/description|narration|particular|detail|remark|reference|^ref|merchant|payee|^arn|^rrn/.test(n)?[i]:[])};
      continue;
    }
    if(!schema||blocked.test(cells.join(' ')))continue;
    const day=cells[schema.date]?.match(datePattern)?.[0];
    const raw=cells[schema.credit>=0?schema.credit:schema.amount]||'';
    const kind=key(cells[schema.type]||'');
    if(/^(dr|debit|withdrawal)$/.test(kind))continue;
    if(schema.credit<0&&!/^(cr|credit|deposit)$/.test(kind)&&!/\bcr\.?$/i.test(raw.trim()))continue;
    const value=paise(raw);
    if(!day||!value)continue;
    result.push({date:day,amount:value,description:schema.desc.map(i=>cells[i]).filter(Boolean).join(' · ').slice(0,300),line:index+1});
  }
  return result;
}
export function pdfRows(lines){
  const rows=[];
  let creditX=null,others=[];
  for(const [index,line] of lines.entries()){
    const text=line.map(i=>i.str).join(' ');
    const date=text.match(datePattern)?.[0];
    if(!date){
      const header=line.find(i=>/^(?:credits?|deposits?)(?: amount| amt)?(?: \(INR\))?$/i.test(i.str));
      if(header){
        creditX=header.x+header.width/2;
        others=line.filter(i=>i!==header&&/balance|debit|withdrawal/i.test(i.str)).map(i=>i.x+i.width/2);
      }
      continue;
    }
    if(blocked.test(text))continue;
    const tagged=[...text.matchAll(/(?:^|\s)([\d,]+(?:\.\d{1,2})?)\s*cr\b/gi)];
    let amount=0;
    if(creditX!==null&&others.length){
      const values=line.filter(i=>{
        const center=i.x+i.width/2, distance=Math.abs(center-creditX);
        return paise(i.str)&&distance<32&&others.every(x=>Math.abs(center-x)>distance+5);
      });
      if(values.length===1)amount=paise(values[0].str);
    }else if(tagged.length===1&&!/\b(?:balance|dr|debit)\b/i.test(text)&&!text.match(/\d+\.\d{2}.*\d+\.\d{2}/))amount=paise(tagged[0][1]);
    if(amount)rows.push({date,amount,description:text.slice(0,300),line:index+1});
  }
  return rows;
}
