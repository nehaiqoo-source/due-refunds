const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{
  const b=await chromium.launch({channel:'chrome'});
  try{
    const p=await b.newPage({viewport:{width:390,height:844}});
    p.setDefaultTimeout(30000);
    await p.goto(process.argv.includes('--live')?'https://due-refund-check.vercel.app/demo.html':'http://127.0.0.1:4310/demo.html');
    await p.click('#custom summary');
    for(const [n,text] of [['0','₹1,500 missing'],['1500','₹1,500 pending'],['1501','Check the amounts']]){
      await p.fill('[name=pending]',n);
      await p.click('#calculator button');
      assert((await p.innerText('#calculator output')).includes(text));
    }
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await p.click('#allow');
    await p.getByText('Allow payment lookup').click();
    const download=p.waitForEvent('download');
    await p.click('.evidence-download');
    const doc=JSON.parse(fs.readFileSync(await (await download).path()));
    await p.click('#verify summary');
    for(const text of ['Records match','Check failed']){
      await p.setInputFiles('#verify input',{name:'case.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(doc))});
      await p.locator('#verify [role=status]').filter({hasText:text}).waitFor();
      doc.comparison.gap++;
    }
    console.log('PASS custom calculator, mobile width, report round trip and changed amount');
  }finally{await b.close()}
})();
