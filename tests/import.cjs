const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const p=await browser.newPage({viewport:{width:375,height:810}});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    const url=process.argv.includes('--live')?'https://due-refund-check.vercel.app':'http://127.0.0.1:4310';
    await p.goto(url);
    await p.click('header .explore');
    await p.getByText('Demo mode',{exact:true}).waitFor();
    await p.click('#inbox summary');
    await p.click('#example');
    await p.click('#extract');
    assert.equal(await p.inputValue('[name=received]'),'3499');
    await p.fill('[name=asof]','2026-12-19');
    await p.click('#calculator button');
    assert.match(await p.innerText('#calculator output'),/1,500 missing/);
    await p.click('#forget');
    assert.equal(await p.inputValue('#message'),'');
    for(const [name,text] of [['receipt.txt','Refund approved INR 520'],['mail.eml','From: demo@example.org\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Refund approved INR 520</p><img src="https://invalid.example/pixel">']]){
      await p.setInputFiles('#mail',{name,mimeType:'text/plain',buffer:Buffer.from(text)});
      await p.waitForFunction(()=>!document.querySelector('#notice').textContent.includes('Reading'));
      assert.match(await p.inputValue('#message'),/INR 520/);
      await p.click('#extract');
      assert.equal(await p.inputValue('[name=promised]'),'520');
      assert.equal(await p.inputValue('[name=received]'),'');
    }
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await p.click('#deny');
    assert.match(await p.innerText('#route'),/Declined/);
    await p.click('#allow');
    await p.click('#allow');
    await p.waitForSelector('#route i.ok');
    await p.click('#allow');
    await p.waitForSelector('#route i.ok:last-of-type');
    assert.match(await p.innerText('#route'),/Compared/);
    const route=await p.innerText('#route');
    assert.match(route,/₹4,999 promised/);
    assert.match(route,/₹3,499 settled/);
    assert.match(route,/\d+ ms/);
    assert.deepEqual(errors,[]);
    console.log('PASS pasted message, TXT, HTML email, mobile, consent and live agent states');
  }finally{await browser.close()}
})();
