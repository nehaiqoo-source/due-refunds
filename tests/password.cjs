const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:375,height:810}});
    const origin=process.argv.includes('--live')?'https://due-refund-check.vercel.app':'http://127.0.0.1:4310';
    const unexpected=[];
    page.on('request',r=>{
      if(r.method()!=='GET'||!r.url().startsWith(origin+'/')||r.url().includes('DUE-sample'))unexpected.push(r.resourceType());
    });
    page.on('pageerror',e=>console.log(e.message));
    page.setDefaultTimeout(15000);
    await page.goto(origin);
    const field=page.locator('#pdfAccess input');
    async function load(id){
      await page.setInputFiles('#'+id,'tests/fixtures/protected-sample.pdf');
      await field.waitFor();
      assert.equal(await field.inputValue(),'');
    }
    async function unlock(){
      await field.fill('DUE-sample-42');
      await field.press('Enter');
      await field.waitFor({state:'hidden'});
      assert.equal(await field.inputValue(),'');
    }
    await page.click('#purchase summary');
    await load('invoice');
    await field.fill('wrong');
    await page.click('#unlock');
    await page.locator('#pdfAccess [role=alert]').filter({hasText:'try again'}).waitFor();
    assert.equal(await field.inputValue(),'');
    await unlock();
    await page.waitForFunction(()=>document.querySelector('#paid').value==='9999');
    await load('email');
    await page.keyboard.press('Escape');
    await page.getByText(/Cancelled.*confirmation/).waitFor();
    await load('email');
    await unlock();
    await page.waitForFunction(()=>document.querySelector('#source').value.includes('4999'));
    await load('statement');
    await page.click('#dismiss');
    await page.getByText(/Cancelled.*statement/).waitFor();
    await load('statement');
    await unlock();
    await page.locator('#rows').filter({hasText:'3,499'}).waitFor();
    assert.deepEqual(unexpected,[]);
    console.log('PASS protected invoice, confirmation and bank statement, retry, cancellation, input reset and network');
  }finally{await browser.close()}
})();
