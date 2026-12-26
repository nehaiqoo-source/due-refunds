// Multinomial naive Bayes. Train on short English transaction labels in memory.
const examples={
  promised:'refund promised approved initiated issued refund amount refund processed returning refundable expected refund will receive will be credited refund due refund sanctioned reimbursed',
  received:'received settled deposited posted credit credited already credited amount received successfully credited paid back credited to account received so far',
  pending:'pending processing outstanding pending credit still pending in transit awaiting settlement pending payment',
  ignore:'total order purchase price tax fee discount paid balance shipping invoice subtotal original charge deduction savings total amount'
};
const words=s=>s.toLowerCase().match(/[a-z]+/g)||[];
const vocab=new Set(words(Object.values(examples).join(' ')));
const classes=Object.entries(examples).map(([name,text])=>[name,words(text)]);
function classify(context){
  if(/\b(?:not|never|failed|rejected|cancelled|declined|reversed|denied|no)\b/i.test(context))return;
  // A future credit is a promise. For status updates, refund is the subject.
  context=context.replace(/will (?:be )?credited/gi,'promised');
  if(/\b(?:pending|received|deposited|credited|settled|posted)\b/i.test(context)){
    context=context.replace(/\brefund\b/gi,'');
  }
  const tokens=words(context).filter(w=>vocab.has(w));
  if(!tokens.length)return;
  const scores=classes.map(([name,data])=>[name,tokens.reduce((sum,w)=>
    sum+Math.log((1+data.filter(t=>t===w).length)/(data.length+vocab.size)),0)]);
  scores.sort((a,b)=>b[1]-a[1]);
  if(scores[0][1]-scores[1][1]<0.23)return;
  return scores[0][0];
}
function deadline(text){
  const dates=new Set();
  for(const [,value] of text.matchAll(/\b(?:due(?: date)?|expected|by|before|on or before)\s*[:\-]?\s*(\d{4}-\d\d-\d\d|\d{1,2} [a-z]{3,9} \d{4})\b/gi)){
    const date=new Date(value+(value.includes('-')?'T00:00:00Z':' 00:00 UTC'));
    if(Number.isFinite(+date)&&date.getUTCDate()===Number(value.includes('-')?value.slice(-2):value.split(' ')[0]))dates.add(date.toISOString().slice(0,10));
  }
  return dates.size===1?[...dates][0]:'';
}
export function extract(text){
  const choices={promised:new Set(),received:new Set(),pending:new Set()};
  for(const line of text.replace(/Rs\./gi,'Rs').split(/[\n;|!?]|[.,]\s+|\s+(?:and|but)\s+/i)){
    const matches=[...line.matchAll(/(?:₹|\bINR|\bRs\.?)\s*([\d,]+(?:\.\d+)?)/gi)];
    if(matches.length!==1)continue;
    const [match]=matches;
    const number=match[1].replace(/,$/,'');
    if(!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d{1,2})?$/.test(number))continue;
    const raw=number.replaceAll(',','');
    if(raw.split('.')[0].length>8||/[-−]\s*$/.test(line.slice(0,match.index)))continue;
    const key=classify(line.replace(match[0],' '));
    if(choices[key])choices[key].add(raw);
  }
  const fields={due:deadline(text)};
  for(const [key,values] of Object.entries(choices))fields[key]=values.size===1?[...values][0]:'';
  return fields;
}
