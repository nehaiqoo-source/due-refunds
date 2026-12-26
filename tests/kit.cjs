const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const p=await browser.newPage({viewport:{width:390,height:830},reducedMotion:'reduce'});
    const origin=process.argv.includes('--live')?'https://due-refund-check.vercel.app':'http://127.0.0.1:4310';
    const sent=[];
    p.on('request',r=>{if(!r.url().startsWith(origin+'/')||r.method()!=='GET'||/Atlas|919876|private/i.test(r.url()))sent.push(r.resourceType())});
    p.on('pageerror',e=>console.log(e.message));
    await p.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{window.copied=s}}}));
    await p.goto(origin);
    await p.click('#purchase summary');
    await p.fill('#seller','Atlas Books');
    await p.fill('#number','INV-8822');
    await p.fill('#paid','9999');
    await p.fill('#merchant','Atlas Books');
    await p.fill('#reference','RF-123456789012');
    await p.fill('#amount','4999');
    await p.fill('#deadline','2026-01-01');
    const csv='Date,Description,Credit\n02/01/26,Atlas Books PRIVATE 919876543210,3499\n01/01/26,UNRELATED,500';
    await p.setInputFiles('#statement',{name:'private.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
    await p.check('#rows label:first-child input');
    await p.check('#confirmed');await p.click('#calculate');
    await p.click('#prepare');
    assert(!await p.isEnabled('#kitPdf'));
    assert.doesNotMatch(await p.innerText('#preview'),/Atlas|8822|9012|PRIVATE|UNRELATED/);
    await p.check('#consentKit');
    await p.check('#purchaseInfo');
    assert(!await p.isEnabled('#kitPdf'));
    await p.check('#names');await p.check('#ids');
    await p.selectOption('#format','chat');
    await p.check('#consentKit');await p.click('#copy');
    assert.match(await p.evaluate(()=>window.copied),/1,500/);
    await p.selectOption('#format','follow');
    await p.fill('#ticket','TICKET-555111');
    assert.match(await p.inputValue('#draft'),/ending 5111/);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await p.check('#consentKit');
    const dl=p.waitForEvent('download');
    await p.click('#kitPdf');
    const file=await dl;
    assert.equal(file.suggestedFilename(),'DUE-refund-support.pdf');
    const bytes=fs.readFileSync(await file.path());
    const text=await p.evaluate(async bytes=>{
      const pdf=await import('/mime/pdf.js');pdf.GlobalWorkerOptions.workerSrc='/mime/pdf.worker.js';
      const doc=await pdf.getDocument({data:new Uint8Array(bytes)}).promise;
      const lines=[];
      for(let i=1;i<=doc.numPages;i++){
        const items=(await (await doc.getPage(i)).getTextContent()).items;
        lines.push(...items.map(i=>i.str));
      }
      return lines.join(' ');
    },[...bytes]);
    for(const s of ['1,500.00','9,999.00','3,499.00','4,999.00','REFUND TIMELINE','LETTER TO MERCHANT SUPPORT','ending 9012','ending 8822','Atlas Books'])assert(text.includes(s),s);
    assert.doesNotMatch(text,/PRIVATE|UNRELATED|919876|123456789012|INV-8822|5111|private.csv/);
    fs.writeFileSync('work/DUE-refund-support.pdf',bytes);
    await p.fill('#amount','3499');
    assert.equal(await p.inputValue('#ticket'),'');
    await p.check('#rows label:first-child input');await p.check('#confirmed');await p.click('#calculate');
    assert(!await p.isVisible('#prepare'));
    assert.deepEqual(sent,[]);
    console.log('PASS kit, preview, consent, masking, copy, timeline, PDF contents, reset and network');
  }finally{await browser.close()}
})();
