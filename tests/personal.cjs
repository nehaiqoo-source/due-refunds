const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{
  const b=await chromium.launch({channel:'chrome'});
  try{
    const fixture=await b.newPage();
    await fixture.setContent('<p>01/12/2026 Atlas AB1234 3499.00 CR</p>');
    const pdf=await fixture.pdf();
    const p=await b.newPage({viewport:{width:375,height:820},reducedMotion:'reduce'});
    const origin=process.argv.includes('--live')?'https://due-refund-check.vercel.app':'http://127.0.0.1:4310';
    const unexpected=[];
    p.on('request',r=>{if(r.method()!=='GET'||!r.url().startsWith(origin+'/')||/\?(?!v=\d+$)/.test(r.url()))unexpected.push(r.url())});
    p.on('pageerror',e=>console.log(e.message));
    p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,180))});
    await p.goto(origin);
    assert.equal(await p.locator('header .explore').getAttribute('href'),'/demo.html');
    assert.equal(await p.locator('.demo').count(),0);
    assert.equal(await p.title(),'DUE. | Check my refund');
    await p.waitForSelector('#email:enabled');
    await p.setInputFiles('#email',{name:'refund.eml',mimeType:'message/rfc822',buffer:Buffer.from('From: test@example.org\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nMerchant: Atlas Books\nRefund ID: AB-1234\nRefund approved INR 4999\nDue 20 Dec 2025')});
    await p.waitForFunction(()=>document.querySelector('#source').value);
    await p.click('#extract');
    assert.equal(await p.inputValue('#amount'),'4999');
    assert.equal(await p.inputValue('#merchant'),'Atlas Books');
    for(const [name,buffer] of [['bank.csv',Buffer.from('Date,Description,Credit,Debit\n2026-12-01,Other,4999,\n2026-12-02,Atlas AB1234,"3,499.00",\n2026-12-03,ATM,,250')],['bank.pdf',pdf]]){
      await p.setInputFiles('#statement',{name,mimeType:name.endsWith('csv')?'text/csv':'application/pdf',buffer});
      await p.waitForFunction(()=>!document.querySelector('#notice').textContent.startsWith('Reading'));
      console.log(await p.innerText('#notice'));
      assert.match(await p.innerText('#rows'),/^Reference match/);
      assert.equal(await p.locator('#rows :checked').count(),0);
      await p.check('#confirmed');await p.click('#calculate');
      assert.equal(await p.isVisible('#report'),false);
      await p.check('#none');await p.check('#confirmed');await p.click('#calculate');
      assert.match(await p.innerText('#balance'),/4,999 unmatched/);
      await p.check('#rows label:first-child input');
      await p.check('#confirmed');
      await p.click('#calculate');
      assert.match(await p.innerText('#balance'),/1,500 unmatched/);
      assert.match(await p.inputValue('#draft'),/AB-1234/);
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      const downloaded=p.waitForEvent('download');
      await p.click('#download');
      const doc=JSON.parse(fs.readFileSync(await (await downloaded).path()));
      assert.equal(doc.unmatchedPaise,150000);
      assert.equal(doc.credits[0].description,undefined);
      await p.fill('#amount','3499');
      assert.equal(await p.isVisible('#report'),false);
      await p.check('#rows label:first-child input');await p.check('#confirmed');await p.click('#calculate');
      assert.equal(await p.innerText('#balance'),'Amounts match');
      await p.fill('#amount','4999');
    }
    await p.click('#wipe');
    assert.equal(await p.inputValue('#source'),'');
    assert.equal(await p.innerText('#rows'),'');
    assert.deepEqual(unexpected,[]);
    console.log('PASS private refund review, CSV, PDF, redacted report, reset and network');
  }finally{await b.close()}
})();
