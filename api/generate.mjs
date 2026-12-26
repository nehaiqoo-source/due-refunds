import {classify} from '../scripts/inference.mjs';
export default async function handler(req,res){
  if(req.method!=='POST'||req.headers.origin!=='https://'+req.headers.host)return res.status(403).end();
  const intent=await classify(req.body?.partial?'Part of my refund is missing':'The refund is overdue and nothing has arrived',['trace','delay']);
  res.json({response:intent==='trace'?'Could you trace the remaining refund and confirm when it will arrive?':'When should I expect the overdue refund to reach my account?'});
}
