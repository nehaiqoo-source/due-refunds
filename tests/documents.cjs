const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PDFDocument}=require('pdf-lib');
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const fixture=await browser.newPage({viewport:{width:900,height:340}});
    await fixture.setContent('<div style="font:32px/2 Arial;padding:20px">Seller: Atlas Books<br>Invoice No: INV-8822<br>Grand Total INR 9999</div>');
    const png=await fixture.screenshot(),pdf=await fixture.pdf();
    const scan=await PDFDocument.create();
    scan.addPage([900,340]).drawImage(await scan.embedPng(png),{x:0,y:0,width:900,height:340});
    const page=await browser.newPage({viewport:{width:390,height:840},reducedMotion:'reduce'});
    page.setDefaultTimeout(45000);
    const url=process.argv.includes('--live')?'https://due-refund-check.vercel.app':'http://127.0.0.1:4310';
    const unexpected=[];
    page.on('request',r=>{if(!r.url().startsWith(url+'/')||r.method()!=='GET'||/Atlas|INV-8822/.test(r.url()))unexpected.push(r.url().slice(0,90))});
    page.on('pageerror',e=>console.log(e.message.slice(0,150)));
    page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,220))});
    await page.goto(url);
    await page.click('#purchase summary');
    for(const [name,buffer] of [['invoice.pdf',pdf],['bill.png',png],['scan.pdf',Buffer.from(await scan.save())]]){
      await page.setInputFiles('#invoice',{name,buffer,mimeType:name.endsWith('pdf')?'application/pdf':'image/png'});
      await page.waitForFunction(()=>/Check these|No clear|Couldn/.test(document.querySelector('#billStatus').textContent));
      console.log(name,await page.innerText('#billStatus'),await page.inputValue('#paid'));
      assert.equal(await page.inputValue('#paid'),'9999');
      assert.equal(await page.inputValue('#amount'),'');
    }
    await page.fill('#source','Merchant: Atlas Books\nRefund ID: RF-5252\nRefund approved INR 4999');
    await page.click('#extract');
    await page.setInputFiles('#statement',{name:'credits.csv',mimeType:'text/csv',buffer:Buffer.from('Date,Description,Credit\n12/01/26,Atlas Books RF5252,3499\n12/01/26,Atlas Books RF5252,3499')});
    await page.check('#rows label:first-child input');
    await page.check('#rows label:last-child input');
    assert.equal(await page.locator('#rows :checked').count(),1);
    await page.check('#confirmed');await page.click('#calculate');
    assert.match(await page.innerText('#balance'),/1,500/);
    assert.equal(await page.innerText('#steps [aria-current]'),'Result');
    const download=page.waitForEvent('download');await page.click('#pdfReport');
    const bytes=fs.readFileSync(await (await download).path());
    assert.equal((await PDFDocument.load(bytes)).getPageCount(),1);
    const text=await page.evaluate(async buffer=>{
      const pdf=await import('/mime/pdf.js');pdf.GlobalWorkerOptions.workerSrc='/mime/pdf.worker.js';
      const doc=await pdf.getDocument({data:new Uint8Array(buffer)}).promise;
      return (await (await doc.getPage(1)).getTextContent()).items.map(i=>i.str).join(' ');
    },[...bytes]);
    for(const amount of ['1,500.00','9,999.00','3,499.00','4,999.00'])assert(text.includes(amount));
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.click('#wipe');
    assert.equal(await page.inputValue('#paid'),'');
    assert.deepEqual(unexpected,[]);
    console.log('PASS document review, OCR, duplicates, PDF totals, reset and network');
  }finally{await browser.close()}
})();
