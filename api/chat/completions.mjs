const requests=new Map();
export async function run(req,res,draft){
  if(req.method!=='POST'||req.headers.origin!=='https://'+req.headers.host)return res.status(403).end();
  const ip=req.headers['x-real-ip']||'local',now=Date.now();
  for(const [key,v] of requests)if(now>v.until)requests.delete(key);
  const bucket=requests.get(ip)||{until:now+60000,n:0};
  requests.set(ip,bucket);
  if(++bucket.n>20)return res.status(429).end();
  const token=process.env.VERCEL_OIDC_TOKEN||req.headers['x-vercel-oidc-token'];
  if(!token)return res.status(503).json({error:'Gateway identity missing'});
  const {messages,tools}=req.body||{};
  if(!draft&&(!Array.isArray(messages)||JSON.stringify(messages).length>15000||!Array.isArray(tools)||tools.length!==1||
     !['website_read_promise','website_read_credits'].includes(tools[0]?.function?.name)))return res.status(400).end();
  const body={model:'openai/gpt-4.1-mini',max_tokens:140,temperature:0,stream:!draft};
  if(draft)body.messages=[{role:'user',content:'Write one polite English question requesting a refund trace and expected arrival date. Include the word refund. No amounts, greetings or quotation marks.'}];
  else Object.assign(body,{messages,tools,tool_choice:messages.some(m=>m.role==='tool')?'none':'required'});
  const response=await fetch('https://ai-gateway.vercel.sh/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(22000)});
  if(!response.ok){
    console.error('Gateway status',response.status,(await response.json().catch(()=>({}))).error?.type);
    return res.status(502).json({error:'Gateway unavailable',status:response.status});
  }
  if(draft)return res.json({response:(await response.json()).choices[0].message.content});
  res.setHeader('Content-Type','text/event-stream');
  for await(const chunk of response.body)res.write(chunk);
  res.end();
}
export default function handler(req,res){return run(req,res,false)}
