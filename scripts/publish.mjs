import './mail.mjs';
import {cpSync,readFileSync,writeFileSync,readdirSync,rmSync} from 'node:fs';
const site=process.argv[2];
const domains={shopper:'due-refund-check',store:'due-juniper-shop',payment:'due-ledger-bay'};
if(!Object.hasOwn(domains,site))throw Error('Unknown site');
const origins=Object.values(domains).map(n=>'https://'+n+'.vercel.app');
rmSync('dist',{recursive:true,force:true});
cpSync('apps/'+site,'dist',{recursive:true});
cpSync('shared','dist/shared',{recursive:true});
for(const file of readdirSync('dist',{recursive:true})){
  if(!/\.(html|js|json|hocon)$/.test(file))continue;
  let s=readFileSync('dist/'+file,'utf8');
  origins.forEach((url,i)=>s=s.replaceAll('http://127.0.0.1:'+(4310+i),url));
  s=s.replaceAll('http://127.0.0.1:4313/v1','https://'+domains[site]+'.vercel.app/api')
    .replaceAll('http://127.0.0.1:11434/api/generate','/api/generate')
    .replaceAll("location.port==='4312'","location.origin==='"+origins[2]+"'")
    .replaceAll('qwen2.5:1.5b','all-MiniLM-L6-v2')
    .replaceAll('local Ollama model','hosted AI service').replaceAll('local AI','hosted AI')
    .replaceAll('locally with Qwen','on hosted MiniLM').replaceAll('local Qwen','hosted AI').replaceAll('Local Qwen','Hosted AI');
  s=s.replace('Sample records only. No access to your bank account.', 'Sample data only. Allow partner popups to check records.');
  writeFileSync('dist/'+file,s);
}
cpSync('runtime','dist/runtime',{recursive:true});
