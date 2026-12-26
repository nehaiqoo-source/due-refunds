const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({channel:'chrome'});
 try{
  const context=await b.newContext({viewport:{width:390,height:844}});const p=await context.newPage();
  const live=process.argv.includes('--live');
  p.setDefaultTimeout(live?25000:6000);
  const click=(page,name)=>page.getByRole('button',{name,exact:true}).click();
  async function check(){
    await p.goto(live?'https://due-refund-check.vercel.app/':'http://127.0.0.1:4310/');
    await click(p,'Allow lookup');await click(p,'Allow payment lookup');
    await clickReady();
  }
  async function clickReady(){await p.getByText('Start over',{exact:true}).waitFor()}
  let aiTested=false;
  async function review(){
    await click(p,'Verify my case');await click(p,'Review support request');
    if(!aiTested){
      aiTested=true;
      await click(p,live?'Suggest wording with hosted AI':'Suggest wording with local AI');
      await p.locator('#case p').filter({hasText:/suggested wording|original wording/}).waitFor({timeout:20000});
      assert.match(await p.inputValue('textarea'),/₹1,500.*RF-82.*₹4,999.*₹3,499/);
      console.log(await p.inputValue('textarea'));
    }
    const popup=p.waitForEvent('popup');
    await click(p,'Review on Juniper');return popup;
  }
  await check();
  let win=await review();
  await click(win,'Cancel');
  await p.getByText('Cancelled. Nothing submitted.').waitFor();
  await check();
  win=await review();
  const pay=await p.context().newPage();
  await pay.goto(live?'https://due-ledger-bay.vercel.app':'http://127.0.0.1:4312');
  await click(pay,'Simulate ₹1,500 credit');
  await click(win,'Confirm submission');
  await win.getByText(/Records changed/).waitFor();
  if(live) assert.equal(await win.evaluate(()=>localStorage.getItem('juniper.case.R-104')),null);
  else assert.equal(await win.evaluate(async()=>{const session_id=localStorage.getItem('juniper.case.session');const response=await fetch('/api/demo/case',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'read',session_id,order:'R-104'})});return (await response.json()).case;}),null);
  await win.close();
  await click(pay,'Remove sample credit C-18');
  await check();win=await review();
  await click(win,'Confirm submission');
  await p.locator("#case h2").filter({hasText:/JS-.*Open/}).waitFor();
  const id=(await p.textContent('#case h2')).split(' ')[0];
  await win.click('#desk');await click(win,'Mark under review');
  await check();
  assert.equal(await p.textContent('#case h2'),id+' · Under review');
  assert.equal(await p.locator('#label').innerText(),'₹1,500 missing');
  assert.equal(await p.getByText('Verify my case').count(),0);
  await click(pay,'Simulate ₹1,500 credit');
  await click(p,'Recheck refund');await click(p,'Allow lookup');await click(p,'Allow payment lookup');
  await p.locator("#label").filter({hasText:/Refund received in full/}).waitFor();
  assert.equal(await p.textContent('#case h2'),id+' · Under review');
  console.log('PASS cancel, stale evidence, submission, persistence, duplicate prevention, independent settlement');
 }finally{await b.close()}
})();
