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
    await p.goto(live?'https://due-refund-check.vercel.app/demo.html':'http://127.0.0.1:4310/demo.html');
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
      assert.match(await p.inputValue('#case textarea'),/₹1,500.*RF-82.*₹4,999.*₹3,499/);
      console.log(await p.inputValue('#case textarea'));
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
  assert.equal(await win.evaluate(async()=>{const session_id=localStorage.getItem('juniper.case.session');const response=await fetch('/api/demo/case',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'read',session_id,order:'R-104'})});return (await response.json()).case;}),null);
  await win.close();
  await click(pay,'Remove sample credit C-18');
  await check();win=await review();
  await click(win,'Confirm submission');
  await p.locator("#case h2").filter({hasText:/JS-.*Open/}).waitFor();
  const id=(await p.textContent('#case h2')).split(' ')[0];
  await win.click('#desk');
  let reviewer;
  if(live){
    const origin=new URL(win.url()).origin;
    await win.evaluate(()=>Object.defineProperty(navigator,'clipboard',{
      value:{writeText:async text=>{window.testLink=text}}
    }));
    await click(win,'Copy review link');
    await win.getByText(/Review link copied/).waitFor();
    const link=await win.evaluate(()=>window.testLink);
    assert(new URL(link).origin===origin && link.includes('#review='));
    const other=await b.newContext();
    reviewer=await other.newPage();
    await reviewer.goto(origin);
    await reviewer.getByText(/No ticket for/).waitFor();
    await reviewer.goto('about:blank');
    await reviewer.goto(link);
    await reviewer.locator('#case').filter({hasText:id}).waitFor();
    assert.equal(await reviewer.isVisible('#clear'),false);
    await click(reviewer,'Mark under review');
    await reviewer.locator('#case').filter({hasText:'Under review'}).waitFor();
  }else await click(win,'Mark under review');
  await check();
  assert.equal(await p.textContent('#case h2'),id+' · Under review');
  assert.equal(await p.locator('#label').innerText(),'₹1,500 missing');
  assert.equal(await p.getByText('Verify my case').count(),0);
  await p.bringToFront();
  await click(p,'Allow one recheck on return');
  // Headless Chromium may keep both tabs visible.
  await pay.bringToFront();
  await p.evaluate(()=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:true});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await click(pay,'Simulate ₹1,500 credit');
  await pay.getByText('Remove sample credit C-18').waitFor();
  await p.bringToFront();
  await p.evaluate(()=>{
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await p.locator("#label").filter({hasText:/Refund received in full/}).waitFor();
  assert.equal(await p.textContent('#case h2'),id+' · Under review');
  if(live){
    win.once('dialog',d=>d.accept());
    await win.click('#clear');
    await win.getByText(/No ticket for/).waitFor();
    await reviewer.reload();
    await reviewer.getByText(/no longer active/).waitFor();
    console.log('PASS isolated reviewer, status sync and revocation');
  }
  console.log('PASS cancel, stale evidence, submission, persistence, duplicate prevention, independent settlement');
 }finally{await b.close()}
})();
