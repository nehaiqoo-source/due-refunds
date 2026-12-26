const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  for(const port of [4310,4311]){
   const p=await browser.newPage();
   p.on('console',m=>console.log(m.text().slice(0,190)));
   let calls=0,reads=0;
   p.on('request',r=>{
    if(r.url().endsWith('/chat/completions'))calls++;
    if(r.url().endsWith('/order.json'))reads++;
   });
   await p.goto('http://127.0.0.1:'+port+(port===4310?'/demo.html':'/'));
   const initial=reads;
   async function query(q){
    await p.fill('#query',q);
    await p.click('#assistant button');
    await p.waitForSelector('#assistant button:enabled',{timeout:95000});
    const text=await p.textContent('#assistant output');
    console.log(port,calls,reads,text);
    return text;
   }
   assert.match(await query('Refund R-999?'),/Only sample/);
   assert.equal(calls,0);
   assert.equal(reads,initial);
   const response=await query('What refund was promised for R-104?');
   assert.match(response,/₹4,999/);
   assert(calls>0&&reads>initial);
   await p.route('**/order.json',r=>r.fulfill({json:{order:'R-999'}}));
   assert.doesNotMatch(await query('What refund was promised for R-104?'),/₹|17 Dec|RF-82/);
  }
 }finally{await browser.close()}
})();
