import http from 'node:http';
import {realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

import {createChatHandler} from './inference-agent.mjs';

export const HOST='127.0.0.1';
export const PORT=4313;
export const MAX_BODY_BYTES=65536;
export const ALLOWED_ORIGINS=Object.freeze([
  'http://127.0.0.1:4310',
  'http://127.0.0.1:4311',
  'http://127.0.0.1:4312'
]);
const ALLOWED_ORIGIN_SET=new Set(ALLOWED_ORIGINS);
const ALLOWED_HOST=`${HOST}:${PORT}`;
const PATH='/v1/chat/completions';

const noNetwork=async()=>{throw new Error('Local router has no network access');};

function isAllowedHost(host){
  return host===ALLOWED_HOST;
}

function setStatus(res,code){
  if(typeof res.status==='function')res.status(code);
  else res.statusCode=code;
}

function adaptResponse(res){
  const wrapped={
    status(code){setStatus(res,code);return wrapped;},
    setHeader(name,value){res.setHeader(name,value);return wrapped;},
    end(chunk){res.end(chunk);return wrapped;}
  };
  return wrapped;
}

function readBody(req,res){
  return new Promise(resolve=>{
    const declared=Number(req.headers?.['content-length']);
    if(Number.isFinite(declared)&&declared>MAX_BODY_BYTES){
      setStatus(res,413);
      res.end();
      req.resume?.();
      resolve(null);
      return;
    }
    let size=0,done=false;
    const chunks=[];
    const finish=value=>{if(done)return;done=true;resolve(value);};
    req.on('data',chunk=>{
      if(done)return;
      const buf=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
      size+=buf.length;
      if(size>MAX_BODY_BYTES){
        setStatus(res,413);
        res.end();
        finish(null);
        req.resume?.();
        return;
      }
      chunks.push(buf);
    });
    req.on('end',()=>{if(!done)finish(Buffer.concat(chunks).toString('utf8'));});
    req.on('error',()=>{
      if(done)return;
      setStatus(res,400);
      res.end();
      finish(null);
    });
  });
}

export function createLocalRouterHandler({classify}={}){
  // Always ignore process.env and fetch: only the local ONNX classifier may run.
  const chat=createChatHandler({
    ...(classify===undefined?{}:{classify}),
    env:{},
    fetchImpl:noNetwork,
    allowedOrigins:ALLOWED_ORIGINS
  });
  return async function handler(req,res){
    const headers=req?.headers||{};
    const origin=headers.origin;
    if(!isAllowedHost(headers.host)||typeof origin!=='string'||!ALLOWED_ORIGIN_SET.has(origin)){
      setStatus(res,403);
      res.end();
      return;
    }
    res.setHeader('Access-Control-Allow-Origin',origin);
    res.setHeader('Vary','Origin');
    res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers','Content-Type');
    res.setHeader('X-Content-Type-Options','nosniff');
    const path=String(req.url||PATH).split('?')[0];
    if(path!==PATH){
      setStatus(res,404);
      res.end();
      return;
    }
    if(req.method==='OPTIONS'){
      const requestedMethod=headers['access-control-request-method'];
      if(typeof requestedMethod==='string' && requestedMethod.toUpperCase()!=='POST'){
        setStatus(res,403);
        res.end();
        return;
      }
      setStatus(res,204);
      res.end();
      return;
    }
    if(req.method!=='POST'){
      setStatus(res,403);
      res.end();
      return;
    }
    let body;
    if(req.body!==undefined){
      body=typeof req.body==='string'?req.body:JSON.stringify(req.body);
      if(Buffer.byteLength(body)>MAX_BODY_BYTES){
        setStatus(res,413);
        res.end();
        return;
      }
    }else if(typeof req.on==='function'){
      body=await readBody(req,res);
      if(body===null)return;
    }else{
      body='';
    }
    await chat({method:req.method,headers,body},adaptResponse(res));
  };
}

export function createLocalRouterServer(options={}){
  return http.createServer(createLocalRouterHandler(options));
}

export default createLocalRouterHandler();

function isScript(){
  if(!process.argv[1])return false;
  try{
    return realpathSync(process.argv[1])===realpathSync(fileURLToPath(import.meta.url));
  }catch{
    return false;
  }
}

if(isScript()){
  const server=createLocalRouterServer();
  server.listen(PORT,HOST,()=>{
    console.log(`Local MiniLM router listening on http://${ALLOWED_HOST}${PATH}`);
  });
}
