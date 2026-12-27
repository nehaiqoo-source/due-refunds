export const idOK=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9_./-]{1,63}$/i.test(v);
export const dateOK=v=>typeof v==='string'&&/^20\d\d-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export const amountOK=v=>Number.isSafeInteger(v)&&v>0&&v<=99999999999;
export const money=v=>'₹'+(v/100).toLocaleString('en-IN',{maximumFractionDigits:2});
export function check(ok,message='Check the order and refund details.'){
  if(!ok)throw Error(message);
}
export function orderData(row){
  const {order,reference,paid,promised,due,purchased,merchant}=row;
  check(idOK(order)&&idOK(reference)&&amountOK(paid)&&amountOK(promised)&&promised<=paid);
  check(dateOK(due)&&dateOK(purchased)&&due>=purchased,'Check the purchase and refund dates.');
  check(typeof merchant==='string'&&merchant.trim().length>=2&&merchant.length<=70&&!/[\x00-\x1f]/.test(merchant),'Enter a store name.');
  return {order,reference,paid,promised,due,purchased,merchant:merchant.trim()};
}
export function evidenceFor(order,rows){
  check(Array.isArray(rows)&&rows.length<=100,'Select up to 100 credits.');
  let total=0;
  const credits=rows.map(({date,amount})=>{
    check(amountOK(amount)&&dateOK(date)&&date>=order.purchased,'Check the credit amount and date.');
    total+=amount;
    return {date,amount};
  });
  check(total<=order.promised,'Selected credits exceed the refund. Check for unrelated entries.');
  return {credits,total,gap:order.promised-total};
}
