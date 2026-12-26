import {ActionBridgeClient,setActionWindowPrompt} from '/runtime/action-transport.js';
// Hosted sites have separate storage partitions. A user gesture opens the partner's own context.
setActionWindowPrompt(({url})=>{
  const win=window.open(url,'_blank','popup,width=460,height=360');
  if(!win)throw Error('Allow partner popups');
  return win;
});
export const hosted=location.hostname.endsWith('.vercel.app');
export async function read(origin,brand,name,args,top=hosted){
  const client=new ActionBridgeClient(origin+'/bridge/action-bridge.html',brand);
  const timeout=setTimeout(()=>client.dispose(),12000);
  try{
    await client.connect(top);
    const catalog=await client.request('catalog');
    if(!catalog.some(a=>a.name===name && a.effect==='read')) throw Error('Read unavailable');
    return await client.request('execute',{name,args,requestId:crypto.randomUUID()});
  }finally{clearTimeout(timeout);client.dispose()}
}
