const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
(async()=>{
  const b=await chromium.launch({channel:'chrome'});
  try{
    const p=await b.newPage({viewport:{width:390,height:844}});
    let requests=[];
    p.on('console',m=>console.log(m.text()));
    p.on('pageerror',console.error);
    p.on('request',r=>{
      const u=r.url();
      if(u.startsWith('http://127.0.0.1:4311/')||u.startsWith('http://127.0.0.1:4312/')) requests.push(u);
    });
    const cases=[
      {id:'partial',order:'R-104',label:'₹1,500 missing',support:true},
      {id:'still-due',order:'R-105',label:'₹2,000 still due'},
      {id:'full',order:'R-106',label:'Refund received in full'},
      {id:'pending',order:'R-107',label:'₹1,500 pending'},
      {id:'cancellation-deduction',order:'R-108',label:'Refund received in full',
        deduction:/₹4,999 − ₹500 \(Cancellation fee\) = ₹4,499/},
      {id:'conflict',order:'R-109',label:'Payment not verified',failClosed:true},
      {id:'unavailable',order:'R-110',label:'Payment not verified',failClosed:true}
    ];
    for(const c of cases){
      await p.goto('http://127.0.0.1:4310/demo.html');
      await p.selectOption('#scenario',c.id);
      assert.equal(await p.textContent('.order .ref'),'Order '+c.order);
      assert.match(await p.textContent('#assistant-copy'),new RegExp(c.order));
      assert.match(await p.textContent('#assistant-copy'),/Questions use the local MiniLM classifier\./);
      requests=[];
      await p.click('#deny');
      assert.equal(await p.textContent('#label'),'Lookup declined');
      assert.equal(requests.length,0);
    }
    for(const c of cases){
      await p.goto('http://127.0.0.1:4310/demo.html');
      await p.selectOption('#scenario',c.id);
      assert.equal(await p.textContent('.order .ref'),'Order '+c.order);
      requests=[];
      await p.click('#allow');
      await p.waitForSelector('#allow:enabled',{timeout:15000});
      assert.match(await p.textContent('#label'),/promised$/);
      assert.equal(requests.some(u=>u.endsWith('/order.json')),c.id==='partial');
      if(c.deduction) assert.match(await p.textContent('#summary'),c.deduction);
      await p.click('#allow');
      await p.locator('#label').filter({hasText:c.label}).waitFor({timeout:15000});
      assert.equal(requests.some(u=>u.endsWith('/credits.json')),c.id==='partial');
      if(c.deduction) assert.match(await p.textContent('#summary'),c.deduction);
      if(c.failClosed){
        assert.equal(await p.getByRole('button',{name:'Verify my case',exact:true}).count(),0);
        assert.equal((await p.textContent('#case')).trim(),'');
      } else {
        assert.equal(await p.getByRole('button',{name:'Verify my case',exact:true}).count(),c.support?1:0);
      }
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    console.log('PASS seven scenarios, denied, default fixtures, fail closed, deduction');
  }finally{await b.close()}
})();
