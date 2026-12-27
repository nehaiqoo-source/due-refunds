const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const p=await browser.newPage({viewport:{width:390,height:820},reducedMotion:'reduce'});
  const live=process.argv.includes('--live');
  for(const [site,port,param,key] of [['juniper-shop',4311,'order=R-105','R-105'],['ledger-bay',4312,'refund=RF-83','RF-83']]){
   await p.goto((live?'https://due-'+site+'.vercel.app':'http://127.0.0.1:'+port)+'/?'+param);
   await p.waitForSelector('#compare');
   assert.equal(await p.innerText('#lookup-key'),key);
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await p.click('#compare');
   await p.waitForSelector('#allow:enabled');
   assert.match(await p.innerText('.ref'),/R-105/);
   assert.equal(await p.locator('#reads div').count(),0);
  }
  await p.selectOption('#scenario',{index:0});
  for(const n of [1,2]){
   await p.click('#allow');
   await p.waitForSelector('#reads div:nth-child('+n+')',{timeout:45000});
   const t=await p.innerText('#reads div:nth-child('+n+')');
   console.log(t);
   assert.match(t,/Browser graph · .+/);
   assert.match(t,n===1?/4,999 promised · RF-82/:/3,499 settled/);
  }
  assert.match(await p.innerText('#label'),/1,500 missing/);
  await p.click('#allow');assert.equal(await p.locator('#reads div').count(),0);
  console.log('PASS partner links and two graph receipts');
 }finally{await browser.close()}
})();
