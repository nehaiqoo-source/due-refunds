const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [site,port,id,amount] of [['juniper-shop',4311,'#promise-value','₹4,999'],['ledger-bay',4312,'#total','₹3,499 settled']]){
      const page=await browser.newPage({reducedMotion:'reduce'});
      const url=process.argv.includes('--live')?'https://due-'+site+'.vercel.app':'http://127.0.0.1:'+port;
      await page.goto(url);
      await page.waitForFunction(([selector,value])=>document.querySelector(selector)?.textContent===value,[id,amount]);
      assert.equal(await page.locator('#scenario option').count(),7);
      for(const width of [320,390,680,768,1280]){
        await page.setViewportSize({width,height:1020});
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),site+' overflow '+width);
        assert.equal(await page.locator('.studio').evaluate(node=>getComputedStyle(node).display),'grid');
        if(width===390||width===1280)await page.screenshot({path:'work/'+site+'-'+width+'.png'});
      }
      await page.selectOption('#scenario',{index:1});
      await page.waitForURL(/\?/);
      assert.equal(await page.locator('#scenario').evaluate(node=>node.selectedIndex),1);
      console.log('PASS',site);
    }
  }finally{await browser.close()}
})();
