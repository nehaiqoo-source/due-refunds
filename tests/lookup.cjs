const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({channel:'chrome'});
 try{
 const p=await b.newPage();
 let requests=0;
 p.on('console',m=>console.log(m.text()));
 p.on('pageerror',console.error);
 p.on('request',r=>{if(r.url().startsWith('http://127.0.0.1:4311/')) requests++});
 await p.goto('http://127.0.0.1:4310/demo.html');
 await p.click('#deny');
 assert.equal(requests,0);
 for(const expected of ['₹4,999 promised','₹3,000 promised','Unable to verify the promise']){
   await p.click('#allow');
   await p.click('#allow');
   await p.waitForSelector('#allow:enabled',{timeout:15000});
   assert.equal(await p.textContent('#label'),expected);
   if(await p.isVisible('#deny')) await p.click('#deny');
   await p.route('**/order.json',async route=>{
     const record=await (await route.fetch()).json();
     await route.fulfill({json:{...record,paise:300000,order:expected.includes('4,999')?'R-104':'R-999'}});
   });
 }
 assert(requests>0);
 console.log('PASS');
 }finally{await b.close()}
})();
