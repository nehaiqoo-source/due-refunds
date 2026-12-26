import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';

import {createLocalRouterHandler} from '../scripts/local-router.mjs';

const peerSchema={
  type:'object',
  properties:{request:{type:'string',description:'The request to handle.'}},
  required:['request']
};
const juniperTool={type:'function',function:{
  name:'juniper',
  description:'Hand off to the Juniper Supply network. Provide a natural-language request.',
  parameters:peerSchema
}};
const ALLOWED=['http://127.0.0.1:4310','http://127.0.0.1:4311','http://127.0.0.1:4312'];

function requestBody(question='When is R-104 due?'){
  return JSON.stringify({
    model:'all-MiniLM-L6-v2',
    stream:true,
    messages:[
      {role:'system',content:'Use only returned facts.'},
      {role:'user',content:question}
    ],
    tools:[juniperTool]
  });
}

function mockRes(){
  let statusCode=200, ended=false, body='';
  const headers={};
  const res={
    get statusCode(){return statusCode;},
    set statusCode(code){statusCode=code;},
    setHeader(name,value){headers[name.toLowerCase()]=String(value);},
    end(chunk=''){body+=chunk??'';ended=true;},
  };
  return {
    res,
    get status(){return statusCode;},
    get headers(){return headers;},
    get body(){return body;},
    get ended(){return ended;}
  };
}

async function invoke(handler,{method='POST',url='/v1/chat/completions',host='127.0.0.1:4313',origin='http://127.0.0.1:4310',body=requestBody()}={}){
  const out=mockRes();
  const headers={};
  if(host!==null) headers.host=host;
  if(origin!==null) headers.origin=origin;
  const req=Readable.from(body===null?[]:[Buffer.from(body)]);
  req.method=method;
  req.url=url;
  req.headers=headers;
  await handler(req,out.res);
  return out;
}

function parseSse(raw){
  const parts=raw.split('\n\n');
  assert.equal(parts.length,3);
  assert.equal(parts[2],'');
  assert.ok(parts[0].startsWith('data: '));
  assert.equal(parts[1],'data: [DONE]');
  return JSON.parse(parts[0].slice('data: '.length));
}

function toolCall(raw){
  const event=parseSse(raw);
  assert.equal(event.choices.length,1);
  const choice=event.choices[0];
  assert.equal(choice.finish_reason,'tool_calls');
  const call=choice.delta.tool_calls[0];
  assert.equal(call.type,'function');
  return {model:event.model,name:call.function.name,args:JSON.parse(call.function.arguments)};
}

test('allows only the three local origins and host, with exact canonical peer tool request',async()=>{
  for(const origin of ALLOWED){
    let seen=null;
    const handler=createLocalRouterHandler({
      classify:async(text,choices)=>{seen={text,choices};return 'date';}
    });
    const out=await invoke(handler,{origin});
    assert.equal(out.status,200,origin);
    assert.equal(out.headers['content-type'],'text/event-stream');
    assert.equal(out.headers['access-control-allow-origin'],origin);
    assert.equal(out.headers['vary'],'Origin');
    assert.equal(out.headers['access-control-allow-credentials'],undefined);
    const call=toolCall(out.body);
    assert.equal(call.model,'all-MiniLM-L6-v2');
    assert.equal(call.name,'juniper');
    assert.deepEqual(call.args,{request:'R-104 date'});
    assert.deepEqual(Object.keys(call.args),['request']);
    assert.equal(seen.text,'When is R-104 due?');
    assert.deepEqual([...seen.choices].sort(),['amount','date','reference','status','summary']);
  }

  let calls=0;
  const deniedHandler=createLocalRouterHandler({
    classify:async()=>{calls++;return 'date';}
  });
  for(const origin of [
    null,
    '',
    'http://127.0.0.1:4313',
    'http://127.0.0.1:4314',
    'https://127.0.0.1:4310',
    'http://localhost:4310',
    'http://127.0.0.1:4310.evil.test',
    'http://evil.test'
  ]){
    const out=await invoke(deniedHandler,{origin});
    assert.equal(out.status,403,String(origin));
    assert.equal(out.body,'');
    assert.equal(out.headers['access-control-allow-origin'],undefined);
  }
  for(const host of [null,'','127.0.0.1:4310','localhost:4313','127.0.0.1:4313.evil.test','evil.test:4313']){
    const out=await invoke(deniedHandler,{host});
    assert.equal(out.status,403,String(host));
    assert.equal(out.body,'');
  }
  assert.equal((await invoke(deniedHandler,{method:'GET',body:null})).status,403);
  assert.equal((await invoke(deniedHandler,{url:'/v1/models',body:null})).status,404);
  assert.equal(calls,0);
});

test('preflight answers only allowlisted origins and host with safe CORS headers',async()=>{
  let calls=0;
  const handler=createLocalRouterHandler({
    classify:async()=>{calls++;return 'date';}
  });
  for(const origin of ALLOWED){
    const out=await invoke(handler,{method:'OPTIONS',origin,body:null});
    assert.equal(out.status,204,origin);
    assert.equal(out.body,'');
    assert.equal(out.headers['access-control-allow-origin'],origin);
    assert.equal(out.headers['vary'],'Origin');
    assert.match(out.headers['access-control-allow-methods'],/\bPOST\b/);
    assert.match(out.headers['access-control-allow-methods'],/\bOPTIONS\b/);
    assert.match(out.headers['access-control-allow-headers'],/\bContent-Type\b/i);
    assert.equal(out.headers['access-control-allow-credentials'],undefined);
  }
  for(const [origin,host] of [
    ['http://127.0.0.1:4313','127.0.0.1:4313'],
    ['http://evil.test','127.0.0.1:4313'],
    [null,'127.0.0.1:4313'],
    ['http://127.0.0.1:4310','localhost:4313'],
    ['http://127.0.0.1:4310',null]
  ]){
    const out=await invoke(handler,{method:'OPTIONS',origin,host,body:null});
    assert.equal(out.status,403,String(origin));
    assert.equal(out.body,'');
    assert.equal(out.headers['access-control-allow-origin'],undefined);
  }
  assert.equal(calls,0);
});

test('rejects oversized bodies before the classifier and never uses live env credentials',async()=>{
  const previous={
    endpoint:process.env.DUE_AGENT_LLM_ENDPOINT,
    model:process.env.DUE_AGENT_LLM_MODEL,
    key:process.env.DUE_AGENT_LLM_API_KEY
  };
  process.env.DUE_AGENT_LLM_ENDPOINT='https://api.openai.com/v1';
  process.env.DUE_AGENT_LLM_MODEL='planner';
  process.env.DUE_AGENT_LLM_API_KEY='sk-test-local-router-must-ignore';
  try{
    let calls=0;
    const handler=createLocalRouterHandler({
      classify:async()=>{calls++;return 'status';}
    });
    const big=requestBody('R-104 '+'x'.repeat(70000));
    const oversized=await invoke(handler,{body:big});
    assert.equal(oversized.status,413);
    assert.equal(oversized.body,'');
    assert.equal(calls,0);

    const ok=await invoke(handler,{body:requestBody('What is the status of R-104?')});
    assert.equal(ok.status,200);
    assert.equal(toolCall(ok.body).model,'all-MiniLM-L6-v2');
    assert.equal(ok.body.includes('sk-test-local-router-must-ignore'),false);
    assert.equal(calls,1);
  }finally{
    for(const [name,value] of [
      ['DUE_AGENT_LLM_ENDPOINT',previous.endpoint],
      ['DUE_AGENT_LLM_MODEL',previous.model],
      ['DUE_AGENT_LLM_API_KEY',previous.key]
    ]){
      if(value===undefined) delete process.env[name];
      else process.env[name]=value;
    }
  }
});
