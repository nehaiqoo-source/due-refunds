import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'node:http';
import {mkdirSync} from 'node:fs';
import {connectedStore,respond} from '../server/connected.mjs';
mkdirSync('work',{recursive:true});
const db=new DatabaseSync('work/connected.sqlite');
db.exec('PRAGMA foreign_keys=ON');
const store=connectedStore((text,args=[])=>db.prepare(text.replace(/\$(\d+)/g,'?')).all(...Array.from(text.matchAll(/\$(\d+)/g),m=>args[Number(m[1])-1])));
createServer(async(req,res)=>{
  const origin='http://127.0.0.1:4311';
  if(req.headers.origin!==origin||req.url!=='/api/connected'){res.writeHead(403);return res.end()}
  res.setHeader('Access-Control-Allow-Origin',origin);
  res.setHeader('Access-Control-Allow-Headers','Content-Type');
  res.setHeader('Access-Control-Allow-Methods','POST');
  if(req.method==='OPTIONS')return res.end();
  if(req.method!=='POST'){res.writeHead(405);return res.end()}
  try{
    let body='';req.setEncoding('utf8');
    for await(const s of req){body+=s;if(body.length>100000)throw Error()}
    const [code,value]=await respond(store,JSON.parse(body));
    res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));
  }catch{res.writeHead(400);res.end()}
}).listen(4314,'127.0.0.1');
