import {neon} from '@neondatabase/serverless';
import {connectedStore,respond} from '../server/connected.mjs';
let store;
export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST'||req.headers.origin!=='https://'+req.headers.host||!req.headers['content-type']?.startsWith('application/json'))return res.status(403).end();
  if(!process.env.DATABASE_URL)return res.status(503).json({error:'Merchant storage unavailable.'});
  if(!store){
    const sql=neon(process.env.DATABASE_URL);
    store=connectedStore((text,args=[])=>sql.query(text,args));
  }
  const [status,data]=await respond(store,req.body);
  res.status(status).json(data);
}
