export const money=paise=>'₹'+(paise/100).toLocaleString('en-IN',{maximumFractionDigits:2});
function requireMatch(ok){
  if(!ok) throw Error('Incomplete or inconsistent refund records');
}
export function dateOK(value){
  return /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0,10)===value;
}
export function totals(data){
  requireMatch(data.complete===true && data.currency==='INR' && dateOK(data.asOf) &&
    Array.isArray(data.credits) && data.refund && data.destination);
  const rows=new Map();
  let settled=0,pending=0;
  for(const row of data.credits){
    requireMatch(typeof row.id==='string' && row.id.trim() && Number.isSafeInteger(row.paise) &&
      row.paise>0 && ['settled','pending'].includes(row.status));
    for(const key of ['refund','currency','destination'])
      requireMatch(!(key in row) || row[key]===data[key]);
    const prior=rows.get(row.id);
    if(prior){
      requireMatch(prior.paise===row.paise && prior.status===row.status);
      continue;
    }
    rows.set(row.id,row);
    if(row.status==='settled') settled+=row.paise;
    else pending+=row.paise;
  }
  requireMatch(Number.isSafeInteger(settled+pending));
  return {settled,pending,rows:[...rows.values()]};
}
export function compare(store,data){
  requireMatch(['refund','currency','destination'].every(k=>store[k]===data[k]) &&
    dateOK(store.dueISO) && Number.isSafeInteger(store.paise) && store.paise>0);
  const t=totals(data);
  const gap=store.paise-t.settled-t.pending;
  requireMatch(gap>=0);
  const overdue=data.asOf>store.dueISO;
  const title=gap ? money(gap)+(overdue?' missing':' still due') :
    t.pending ? money(t.pending)+' pending' : 'Refund received in full';
  return {...t,title,gap,overdue};
}
