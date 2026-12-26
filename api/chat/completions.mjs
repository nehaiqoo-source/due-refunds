import {classify} from '../../scripts/inference.mjs';
export default async function handler(req,res){
  if(req.method!=='POST'||req.headers.origin!=='https://'+req.headers.host)return res.status(403).end();
  const {messages,tools}=req.body||{};
  const name=tools?.[0]?.function?.name;
  const question=messages?.find?.(m=>m.role==='user')?.content;
  if(typeof question!=='string'||question.length>1000||!['website_read_promise','website_read_credits'].includes(name))return res.status(400).end();
  const payment=name==='website_read_credits';
  const done=messages.some(m=>m.role==='tool');
  const args=payment?{refund:'RF-82'}:{order:'R-104'};
  if(!done)args.focus=await classify(question,payment?['pending','settled','summary']:['amount','date','reference','status','summary']);
  const delta=done?{content:'Check the verified record for the result.'}:{tool_calls:[{index:0,id:'call_'+crypto.randomUUID(),type:'function',function:{name,arguments:JSON.stringify(args)}}]};
  res.setHeader('Content-Type','text/event-stream');
  res.end('data: '+JSON.stringify({model:'all-MiniLM-L6-v2',choices:[{index:0,delta,finish_reason:done?'stop':'tool_calls'}]})+'\n\ndata: [DONE]\n\n');
}
