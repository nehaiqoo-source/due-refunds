import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {orderData,evidenceFor,idOK,check} from '../shared/v4.mjs';

const secret=()=>randomBytes(32).toString('hex');
const hash=value=>{
  check(typeof value==='string'&&/^[0-9a-f]{64}$/.test(value),'A valid private key is required.');
  return createHash('sha256').update(value).digest('hex');
};
const now=()=>new Date().toISOString();
export function connectedStore(query){
  let ready;
  const setup=async()=>{
    await query('CREATE TABLE IF NOT EXISTS due_v4_merchants (owner TEXT PRIMARY KEY)');
    await query('CREATE TABLE IF NOT EXISTS due_v4_orders (owner TEXT NOT NULL REFERENCES due_v4_merchants(owner) ON DELETE CASCADE, code TEXT NOT NULL, access_key TEXT UNIQUE, version INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(owner,code))');
  };
  return async b=>{
    ready??=setup().catch(e=>{ready=null;throw e});
    await ready;
    if(b.action==='create'){
      const key=secret();
      await query('INSERT INTO due_v4_merchants(owner) VALUES ($1)',[hash(key)]);
      return {key};
    }
    const guest=['read','submit'].includes(b.action);
    const key=hash(b.key);
    if(!guest){
      const accounts=await query('SELECT owner FROM due_v4_merchants WHERE owner=$1',[key]);
      check(accounts.length,'Workspace key not recognised.');
      if(b.action==='list'){
        const result=await query('SELECT body FROM due_v4_orders WHERE owner=$1 ORDER BY code',[key]);
        return {orders:result.map(r=>JSON.parse(r.body))};
      }
      if(b.action==='import'){
        check(Array.isArray(b.orders)&&b.orders.length>0&&b.orders.length<=100,'Import 1 to 100 orders.');
        const args=[];
        const slots=b.orders.map(input=>{
          const row={...orderData(input),status:'Draft',version:1};
          const i=args.length;
          args.push(key,row.order,JSON.stringify(row));
          return '($'+(i+1)+',$'+(i+2)+',1,$'+(i+3)+')';
        });
        await query('INSERT INTO due_v4_orders(owner,code,version,body) VALUES '+slots.join(','),args);
        return {count:b.orders.length};
      }
      if(b.action==='close'){
        await query('DELETE FROM due_v4_merchants WHERE owner=$1',[key]);return {deleted:true};
      }
    }
    if(!guest)check(idOK(b.order));
    const where=guest?'access_key=$1':'owner=$1 AND code=$2';
    const args=guest?[key]:[key,b.order];
    const [entry]=await query('SELECT body,version FROM due_v4_orders WHERE '+where,args);
    check(entry,'Order unavailable. Check whether the private link is still active.');
    const row=JSON.parse(entry.body);
    if(guest){
      check(row.status==='Approved');
      if(b.action==='read')return row;
      check(row.order===b.order&&!row.ticket,'Check for an existing ticket before submitting.');
    }
    check(b.version===entry.version,'Record changed. Refresh and review it again.');
    let change='',token;
    if(b.action==='delete'){
      const result=await query('DELETE FROM due_v4_orders WHERE owner=$1 AND code=$2 AND version=$3 RETURNING code',[...args,b.version]);
      check(result.length);return {deleted:true};
    }
    if(b.action==='approve'||b.action==='rotate'){
      check(row.status===(b.action==='approve'?'Draft':'Approved'));
      row.status='Approved';row.approvedAt??=now();
      token=secret();args.push(hash(token));change=',access_key=$3';
      row.active=true;
    }else if(b.action==='revoke'){
      row.active=false;change=',access_key=NULL';
    }else if(b.action==='submit'){
      const evidence=evidenceFor(row,b.credits);
      check(evidence.gap>0,'There is no outstanding amount.');
      row.ticket={id:'JS-'+randomUUID(),created:now(),status:'Open',...evidence};
    }else if(b.action==='reply'){
      check(row.ticket&&['Under review','Replied'].includes(b.status));
      check(typeof b.reply==='string'&&b.reply.trim().length>0&&b.reply.length<=700,'Enter a reply of up to 700 characters.');
      Object.assign(row.ticket,{status:b.status,reply:b.reply.trim(),updated:now()});
    }else throw Error('Unknown action.');
    row.version++;
    args.push(JSON.stringify(row),entry.version);
    const result=await query('UPDATE due_v4_orders SET body=$'+(args.length-1)+',version=version+1'+change+' WHERE '+where+' AND version=$'+args.length+' RETURNING code',args);
    check(result.length,'Record changed. Refresh and review it again.');
    return token?{row,token}:{row};
  };
}
export async function respond(store,body){
  try{
    check(body&&typeof body==='object'&&JSON.stringify(body).length<=80000);
    return [200,await store(body)];
  }catch(e){
    if(e.code)return [409,{error:String(e.code)==='23505'||e.errcode===1555?'Duplicate order ID. No rows were imported.':'Storage unavailable or duplicate order. Refresh and try again.'}];
    return [400,{error:e.constructor===Error?e.message:'Invalid request.'}];
  }
}
