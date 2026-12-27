const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const unified=process.argv.includes('--invoice');
const ui=id=>(unified?'#agent-':'#')+id;
const live=process.argv.includes('--live');
const store=live?'https://due-juniper-shop.vercel.app':'http://127.0.0.1:4311';
const due=live?'https://due-refund-check.vercel.app':'http://127.0.0.1:4310';
const bank=live?'https://due-ledger-bay.vercel.app':'http://127.0.0.1:4312';
const row='merchant,order,purchased,paid,reference,promised,due\nJuniper Supply,JS-5101,2026-12-08,5499,JS-RF-8401,4999,2026-12-20';
const file=(name,text)=>({name,mimeType:'text/csv',buffer:Buffer.from(text)});
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 const m=await browser.newPage({viewport:{width:390,height:840}});
 const p=await browser.newPage({viewport:{width:390,height:840}});
 const errors=[];
 for(const ctx of [m.context(),p.context()]){
   ctx.setDefaultTimeout(live?35000:8000);
   ctx.on('page',tab=>tab.on('pageerror',e=>console.log('popup error',e.message.slice(0,130))));
   ctx.on('request',r=>{if(r.postData()?.includes('UNRELATED_PERSONAL_TRANSFER')||r.url().includes('UNRELATED_PERSONAL_TRANSFER'))errors.push('raw data')});
 }
 let key;
 const visible=(page,id,txt)=>page.locator(id).filter({hasText:txt}).first().waitFor();
 const click=(page,name)=>page.getByRole('button',{name,exact:true}).first().click();
 const popup=async selector=>{
   const [win]=await Promise.all([p.waitForEvent('popup'),p.click(selector)]);
   return win;
 };
 async function checkWidth(page){
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 }
 try{
   await m.goto(store+'/merchant.html');
   await m.click('#create');await m.waitForSelector('#newKey');
   key=await m.inputValue('#newKey');assert.equal(key.length,64);
   await m.click('#saved');await m.waitForSelector('#workspace');
   await m.locator('#entry details summary').click();
   await m.setInputFiles('#csv',file('orders.csv',row));await m.click('#upload');
   await click(m,'Approve refund');await m.waitForSelector('#link');
   const link=await m.inputValue('#link');
   assert(link.startsWith(due+'/connected.html#'));await checkWidth(m);
   console.log('Merchant approved and linked');
   let invoice;
   if(unified){
     await m.evaluate(()=>{window.print=()=>{}});
     await m.click('#privateInvoice');
     invoice=await m.pdf();
     await m.evaluate(()=>window.onafterprint());
   }
   await m.click('#logout');await m.fill('#secret',key);await m.click('#login');await m.waitForSelector('#workspace');
   if(unified){
     await p.goto(due);
     await p.click('#purchase summary');
     await p.setInputFiles('#invoice',{name:'invoice.pdf',mimeType:'application/pdf',buffer:invoice});
     await visible(p,'#route','Private Juniper invoice');
     assert.equal(await p.inputValue('#number'),'JS-5101');
     assert.equal(await p.inputValue('#seller'),'Juniper Supply');
     await checkWidth(p);
   }else await p.goto(link);
   await p.waitForSelector(ui('keyLabel'),{state:'hidden'});
   assert(!p.url().includes('#'));
   let w;
   if(unified)w=await popup(ui('read'));
   else await p.click(ui('read'));
   await visible(p,ui('promised'),'4,999');
   console.log('Customer received private order');
   if(!unified)w=await popup(ui('ledger'));
   await w.waitForURL(bank+'/connect/index.html');
   await w.waitForSelector('#files:enabled');
   assert.equal(new URL(w.url()).origin,bank);
   const csv='Date,Description,Credit\n15/12/2026,Juniper Supply JS-RF-8401,3499\n16/12/2026,UNRELATED_PERSONAL_TRANSFER,4999';
   await w.setInputFiles('#files',[file('a.csv',csv),file('b.csv',csv)]);
   await visible(w,'#stats','2 possible duplicates');
   await w.check('#rows label:first-child input');await checkWidth(w);
   await w.check('#agree');await w.click('#share');
   await visible(p,ui('balance'),'1,500 unmatched');await checkWidth(p);
   assert(!await p.getByText('UNRELATED_PERSONAL_TRANSFER').count());
   console.log('Ledger returned only approved entries');
   w=await popup(ui('submit'));await visible(w,'#details','1,500');
   await w.click('#cancel');await visible(p,ui('status'),'No confirmation');
   await m.click('#reload');await visible(m,'#counts','0 requests');
   w=await popup(ui('submit'));await visible(w,'#details','1,500');await w.click('#confirm');
   await visible(p,ui('response'),'Open');
   await m.click('#reload');await visible(m,'#orders','1,500');
   assert(!await m.getByText('UNRELATED_PERSONAL_TRANSFER').count());
   await m.fill('#orders textarea','Checking the payment reference.');
   await click(m,'Publish reply');await visible(m,'#orders','Replied');
   await p.click(ui('read'));
   await visible(p,ui('response'),'Checking the payment reference.');
   console.log('Merchant received complaint and customer received reply');
   w=await popup(ui('ledger'));await w.waitForSelector('#files:enabled');
   await w.setInputFiles('#files',file('updated.csv',csv+'\n18/12/2026,Juniper Supply JS-RF-8401,1500'));
   await w.check('#rows label:first-child input');await w.check('#rows label:nth-child(2) input');
   await w.check('#agree');await w.click('#share');
   await visible(p,ui('balance'),'Selected amounts match');
   await click(m,'Revoke link');await visible(m,'#orders','No active link');
   await p.click(ui('read'));
   await visible(p,ui('status'),'Order unavailable');
   assert(!await p.isVisible(ui('promise')));assert.deepEqual(errors,[]);
   console.log('PASS full recheck and link revocation');
 }catch(e){
   for(const [page,id] of [[m,'#feedback'],[p,ui('status')]])console.log(await page.locator(id).textContent({timeout:1000}).catch(()=>'unavailable'));
   for(const page of p.context().pages())if(page!==p)console.log('popup',new URL(page.url()).origin,(await page.locator('body').innerText({timeout:1000}).catch(()=>'')).slice(0,220));
   throw e;
 }finally{
   if(key)await m.evaluate(async key=>{const {service}=await import('/service.js');await service('close',key)},key).catch(()=>console.log('cleanup failed'));
   await browser.close();
 }
})();
