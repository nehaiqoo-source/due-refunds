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
export function dayValue(raw=''){
  const match=raw.match(/^(\d{1,4})[ ./-](\d{1,2}|[a-z]+)[ ./-](\d{2,4})$/i);
  if(!match)return null;
  let [,d,m,y]=match;
  if(d.length===4)[d,y]=[y,d];
  if(y.length===2)y='20'+y;
  if(y.length!==4)return null;
  if(!Number(m))m=1+'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(m.slice(0,3).toLowerCase());
  const time=Date.UTC(+y,m-1,+d),date=new Date(time);
  return date.getUTCMonth()===m-1&&date.getUTCDate()===+d?time/86400000:null;
}
export function rankCredits(rows,merchant,reference,total,due){
  const ref=key(reference),name=key(merchant.replace(/\b(?:private|pvt|limited|ltd|inc)\.?/gi,''));
  const target=dayValue(due),seen=new Map();
  return rows.map((row,id)=>{
    const words=row.description.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const contains=query=>query.length>=3&&words.some((word,i)=>{
      let value=word;
      for(let j=i+1;j<words.length&&value.length<query.length;j++)value+=words[j];
      return value===query;
    });
    const exact=ref.length>=4&&contains(ref);
    const brand=contains(name);
    const equal=total===row.amount;
    const day=dayValue(row.date);
    const near=day!==null&&target!==null&&Math.abs(day-target)<=10;
    const why=[];
    if(exact)why.push('Reference match');
    if(brand)why.push('Merchant match');
    if(equal)why.push('Same amount');
    if(near)why.push('Near due date');
    const signature=JSON.stringify([day??row.date,row.amount,words]);
    const duplicate=seen.has(signature);
    if(duplicate)why.push('Possible duplicate');
    seen.set(signature,id);
    const score=100*exact+40*brand+15*equal+5*near-120*duplicate;
    return {row,id,why:why.join(' · '),score,signature,duplicate,likely:exact||brand};
  }).sort((a,b)=>b.score-a.score);
}
export function matchReason(row,merchant,reference,total){
  return rankCredits([row],merchant,reference,total,'')[0].why.split(' · ')[0];
}
export function parseTable(rows){
  const result=[];
  let schema;
  for(const [index,cells] of rows.entries()){
    const names=cells.map(key);
    const find=re=>names.findIndex(n=>re.test(n));
    let date=find(/^(?:transaction|txn|tran|posting)?date(?:time)?$/);
    if(date<0)date=find(/^valuedate$/);
    const credit=find(/^(credit|deposit|cr)(?:s|amt|amount)?(?:inr|rs|cr)?$|^amountcr$/);
    const amount=find(/^amount(?:inr|rs)?$/);
    const type=find(/^(?:type|crdr|drcr|transactiontype|drcrindicator|debitcredit|creditdebit)$/);
    if(date>=0&&(credit>=0||amount>=0)){
      schema={date,credit,amount,type,width:cells.length,debit:find(/^(debit|withdrawal)(?:s|amt|amount)?(?:inr|rs)?$/),desc:names.flatMap((n,i)=>/description|narration|particular|detail|remark|reference|^ref|^chq|^cheque|merchant|payee|^arn|^rrn/.test(n)?[i]:[])};
      continue;
    }
    if(!schema||cells.length!==schema.width||blocked.test(cells.join(' ')))continue;
    if(schema.debit>=0&&paise(cells[schema.debit]))continue;
    const day=cells[schema.date]?.match(datePattern)?.[0];
    const raw=cells[schema.credit>=0?schema.credit:schema.amount]||'';
    const kind=key(cells[schema.type]||'');
    if(/^(dr|debit|withdrawal)$/.test(kind))continue;
    if(schema.credit<0&&!/^(cr|credit|deposit)$/.test(kind)&&!/\bcr\.?$/i.test(raw.trim()))continue;
    const value=paise(raw);
    if(!day||dayValue(day)===null||!value)continue;
    result.push({date:day,amount:value,description:schema.desc.map(i=>cells[i]).filter(Boolean).join(' · ').slice(0,300),line:index+1});
  }
  return result;
}
export function pdfRows(lines){
  const rows=[];
  let creditX=null,others=[],debitX=null;
  for(const [index,line] of lines.entries()){
    const text=line.map(i=>i.str).join(' ');
    const date=text.match(datePattern)?.[0];
    if(!date){
      const header=line.find(i=>/^(?:credits?|deposits?)(?: amount| amt\.?)?(?:\s*\((?:INR|Rs\.?)\))?$/i.test(i.str));
      if(header){
        creditX=header.x+header.width/2;
        const debit=line.find(i=>/debit|withdrawal/i.test(i.str));
        debitX=debit?debit.x+debit.width/2:null;
        others=line.filter(i=>i!==header&&/balance|debit|withdrawal/i.test(i.str)).map(i=>i.x+i.width/2);
      }
      continue;
    }
    if(blocked.test(text)||dayValue(date)===null)continue;
    const tagged=[...text.matchAll(/(?:^|\s)([\d,]+(?:\.\d{1,2})?)\s*cr\b/gi)];
    let amount=0;
    if(creditX!==null&&others.length){
      if(debitX!==null&&line.some(i=>paise(i.str)&&Math.abs(i.x+i.width/2-debitX)<26))continue;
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
