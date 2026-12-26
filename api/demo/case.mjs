import {neon} from '@neondatabase/serverless';
import {randomUUID} from 'node:crypto';
import {getScenario} from '../../shared/scenarios.js';
import {compare,money} from '../../shared/reconcile.js';

let initialized;
const uuid=value=>typeof value==='string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
async function setup(sql){
  await sql`CREATE TABLE IF NOT EXISTS due_cases (
    owner_id uuid NOT NULL, order_id text NOT NULL, case_id uuid UNIQUE DEFAULT gen_random_uuid(),
    review_key uuid UNIQUE DEFAULT gen_random_uuid(), request_id uuid NOT NULL,
    status text NOT NULL DEFAULT 'Open', revision integer NOT NULL DEFAULT 1,
    message text NOT NULL, evidence text NOT NULL, snapshot_digest text NOT NULL,
    created_at timestamptz DEFAULT now(), updated_at timestamptz,
    PRIMARY KEY(owner_id,order_id))`;
}
export default async function handle(req,res){
  res.setHeader('Cache-Control','no-store');
  const error=(status,code)=>res.status(status).json({code,error:code});
  if(req.method!=='POST'||req.headers.origin!=='https://'+req.headers.host)return error(403,'origin');
  if(!process.env.DATABASE_URL)return error(503,'database_unavailable');
  const b=req.body||{};
  const {session_id:owner,order,action,review_key:key}=b;
  if(!uuid(owner)||!/^R-10[4-9]$|^R-110$/.test(order)||typeof order!=='string')return error(400,'invalid_request');
  const shared=key!==undefined;
  if(shared&&(!uuid(key)||!['read','update'].includes(action)))return error(403,'invalid_review');
  try{
    const sql=neon(process.env.DATABASE_URL);
    initialized??=setup(sql).catch(e=>{initialized=null;throw e});
    await initialized;
    const access=shared?sql`review_key=${key}::uuid`:sql`owner_id=${owner}::uuid`;
    const reply=row=>{
      if(!row)return res.json({case:null});
      const {owner_id,review_key,...record}=row;
      record.case_id='JS-'+row.case_id;
      if(!shared)record.review_key=review_key;
      return res.json({case:record});
    };
    if(action==='read'){
      const [row]=await sql`SELECT * FROM due_cases WHERE ${access} AND order_id=${order}`;
      return reply(row);
    }
    if(action==='reset'){
      await sql`DELETE FROM due_cases WHERE ${access} AND order_id=${order}`;
      return reply(null);
    }
    if(action==='update'){
      if(!uuid(String(b.case_id).slice(3))||!String(b.case_id).startsWith('JS-')||b.new_status!=='Under review'||!Number.isSafeInteger(b.expected_revision))return error(400,'bad_update');
      const [row]=await sql`UPDATE due_cases SET status='Under review',updated_at=now(),revision=revision+1
        WHERE ${access} AND order_id=${order} AND case_id=${b.case_id.slice(3)} AND revision=${b.expected_revision} AND status='Open' RETURNING *`;
      return row?reply(row):error(409,'stale_revision');
    }
    if(!['snapshot','create'].includes(action))return error(400,'invalid_action');
    const {promise,ledger}=getScenario(order);
    if(promise.refund!==b.refund||order!=='R-104')return error(409,'unknown_order');
    const t=compare(promise,ledger);
    if(!t.overdue||!t.gap)return error(409,'not_overdue');
    const digest=Buffer.from(JSON.stringify([promise,ledger])).toString('base64url');
    if(action==='snapshot')return res.json({snapshot:{digest}});
    if(b.snapshot_digest!==digest)return error(409,'stale_snapshot');
    if(!uuid(b.request_id)||typeof b.message!=='string'||!b.message.trim()||b.message.length>900)return error(400,'bad_message');
    const evidence=['Order '+order+' · Refund '+b.refund,'Juniper Supply · '+money(promise.paise)+' due '+promise.dueISO,
      'Ledger Bay · '+ledger.asOf+' · '+money(t.settled)+' settled · '+money(t.pending)+' pending',
      ...t.rows.map(c=>c.id+' · '+c.status+' · '+money(c.paise)),'Unaccounted for · '+money(t.gap)].join('\n');
    if(evidence!==b.evidence)return error(409,'stale_snapshot');
    const [row]=await sql`INSERT INTO due_cases (owner_id,order_id,request_id,message,evidence,snapshot_digest)
      VALUES (${owner},${order},${b.request_id},${b.message},${evidence},${digest})
      ON CONFLICT (owner_id,order_id) DO UPDATE SET owner_id=EXCLUDED.owner_id RETURNING *`;
    return reply(row);
  }catch(e){console.error('Case storage',e.code||e.name);return error(503,'storage_failed')}
}
