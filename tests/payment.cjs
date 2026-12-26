const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({channel:'chrome'});
 try{
  const p=await b.newPage({viewport:{width:390,height:844}});
  let contacts=0;
  p.on('request',r=>{if(r.url().startsWith('http://127.0.0.1:4312/'))contacts++});
  const start=async()=>{
    await p.goto('http://127.0.0.1:4310/demo.html');
    await p.click('#allow');
    await p.getByText('Allow payment lookup').waitFor({timeout:6000});
  };
  await start();
  await p.click('#deny');
  assert.equal(contacts,0);
  const credit={id:'C-18',paise:150000,status:'settled'};
  for(const [expected,change] of [
    ['₹1,500 missing',null],
    ['Refund received in full',d=>d.credits.push(credit)],
    ['₹1,500 pending',d=>d.credits.push({...credit,status:'pending'})],
    ['₹1,500 missing',d=>d.credits.push(d.credits[0])],
    ['Payment not verified',d=>d.currency='USD'],
    ['Payment not verified',d=>d.destination='other'],
    ['Payment not verified',d=>d.refund='RF-99'],
    ['Payment not verified',d=>d.complete=false],
    ['Payment not verified','offline']
  ]){
    await p.unroute('**/credits.json');
    if(change) await p.route('**/credits.json',async r=>{
      if(change==='offline')return r.abort();
      const json=await (await r.fetch()).json();change(json);await r.fulfill({json});
    });
    await start();
    await p.click('#allow');
    await p.getByText('Start over').waitFor({timeout:6000});
    assert.equal(await p.textContent('#label'),expected);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  console.log('Payment comparison passed');
  await p.unroute('**/credits.json');
  await p.goto('http://127.0.0.1:4312');
  await p.click('#assistant button');
  await p.waitForSelector('#assistant button:enabled',{timeout:95000});
  const response=await p.textContent('output');
  console.log(response);
  assert.match(response,/₹3,499/);
 }finally{await b.close()}
})();
