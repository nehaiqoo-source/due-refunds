import {randomUUID} from 'node:crypto';

const CLASSIFIER_MODEL='all-MiniLM-L6-v2';
const FALLBACK_MODEL='deterministic-fallback';
const FOLLOWUP_MODEL='deterministic-followup';

export const TOOL_RULES=Object.freeze({
  website_read_promise:Object.freeze({
    idField:'order',
    idPattern:/^R-\d{1,16}$/,
    focusChoices:Object.freeze(['amount','date','reference','status','summary']),
    defaultFocus:'summary'
  }),
  website_read_credits:Object.freeze({
    idField:'refund',
    idPattern:/^RF-\d{1,16}$/,
    focusChoices:Object.freeze(['pending','settled','summary']),
    defaultFocus:'summary'
  })
});

const PEER_RULES=Object.freeze({
  juniper:Object.freeze({
    description:'Hand off to the Juniper Supply network. Provide a natural-language request.',
    focusChoices:TOOL_RULES.website_read_promise.focusChoices,
    defaultFocus:TOOL_RULES.website_read_promise.defaultFocus
  }),
  ledger:Object.freeze({
    description:'Hand off to the Ledger Bay network. Provide a natural-language request.',
    focusChoices:TOOL_RULES.website_read_credits.focusChoices,
    defaultFocus:TOOL_RULES.website_read_credits.defaultFocus
  })
});

const ruleFor=name=>Object.hasOwn(TOOL_RULES,name)
  ?TOOL_RULES[name]
  :Object.hasOwn(PEER_RULES,name)?PEER_RULES[name]:null;

// Fixed, server-side allowlist. No endpoint is enabled unless all of endpoint,
// model and API key are explicitly present in the server environment.
const ALLOWED_LLM_ENDPOINTS=Object.freeze(new Map([
  ['https://api.openai.com/v1','openai']
]));

const MAX_MESSAGES=64;
const MAX_TOOLS=8;
const MAX_QUESTION=1000;
const MAX_MESSAGE_CONTENT=50000;
const MAX_PLANNER_CONTEXT_CHARS=160;
const SAFE_PLANNER_TERMS=Object.freeze(new Set([
  'amount','date','reference','status','summary','pending','settled',
  'promise','promised','refund','refunds','credit','credits','order','orders',
  'due','when','how','much','paid','pay','payment','money','rupees','paise','inr',
  'show','check','tell','what','is','was','are','my','the','for','of','about',
  'details','information','info','latest','current'
]));

class InvalidRequest extends Error {}

const isPlain=value=>value!==null && typeof value==='object' && !Array.isArray(value);
const invalid=message=>{throw new InvalidRequest(message);};

export function isAllowedLlmEndpoint(value){
  if(typeof value!=='string') return false;
  let url;
  try { url=new URL(value); }
  catch { return false; }
  if(url.protocol!=='https:' || url.username || url.password || url.search || url.hash) return false;
  const base=(url.href.endsWith('/')?url.href.slice(0,-1):url.href);
  return ALLOWED_LLM_ENDPOINTS.has(base);
}

export function readLlmConfig(env=process.env){
  const rawEndpoint=typeof env?.DUE_AGENT_LLM_ENDPOINT==='string'?env.DUE_AGENT_LLM_ENDPOINT.trim():'';
  const model=typeof env?.DUE_AGENT_LLM_MODEL==='string'?env.DUE_AGENT_LLM_MODEL.trim():'';
  const apiKey=typeof env?.DUE_AGENT_LLM_API_KEY==='string'?env.DUE_AGENT_LLM_API_KEY.trim():'';
  if(!rawEndpoint || !model || !apiKey || !/^[A-Za-z0-9._:/-]{1,120}$/.test(model)) return null;
  let endpoint=rawEndpoint;
  if(endpoint.endsWith('/')) endpoint=endpoint.slice(0,-1);
  if(!isAllowedLlmEndpoint(endpoint)) return null;
  const parsedTimeout=Number(env?.DUE_AGENT_LLM_TIMEOUT_MS);
  const timeoutMs=Number.isFinite(parsedTimeout)&&parsedTimeout>0
    ? Math.min(10000,Math.max(1,Math.floor(parsedTimeout)))
    : 4000;
  return {endpoint,model,apiKey,timeoutMs};
}

function validateFocusEnum(rule,value){
  if(!Array.isArray(value) || value.length!==rule.focusChoices.length) return false;
  return rule.focusChoices.every(choice=>value.includes(choice)) &&
    value.every(choice=>typeof choice==='string' && rule.focusChoices.includes(choice));
}

function validateToolSchema(name,parameters){
  const rule=TOOL_RULES[name];
  if(!isPlain(parameters)) invalid('Invalid tool schema');
  const keys=Object.keys(parameters).sort();
  if(keys.join(',')!=='additionalProperties,properties,required,type') invalid('Invalid tool schema');
  if(parameters.type!=='object' || parameters.additionalProperties!==false) invalid('Invalid tool schema');
  if(!Array.isArray(parameters.required) || parameters.required.length!==1 || parameters.required[0]!==rule.idField){
    invalid('Invalid tool schema');
  }
  if(!isPlain(parameters.properties)) invalid('Invalid tool schema');
  const propKeys=Object.keys(parameters.properties).sort();
  if(propKeys.join(',')!==[rule.idField,'focus'].sort().join(',')) invalid('Invalid tool schema');
  for(const key of [rule.idField,'focus']){
    const property=parameters.properties[key];
    if(!isPlain(property) || property.type!=='string') invalid('Invalid tool schema');
    if(Object.keys(property).some(k=>!['type','description','enum'].includes(k))) invalid('Invalid tool schema');
    if(Object.hasOwn(property,'description') && typeof property.description!=='string') invalid('Invalid tool schema');
  }
  const focus=parameters.properties.focus;
  if(Object.hasOwn(focus,'enum') && !validateFocusEnum(rule,focus.enum)) invalid('Invalid tool schema');
}

function validatePeerToolSchema(name,fn){
  const rule=PEER_RULES[name];
  if(!isPlain(fn) || Object.keys(fn).sort().join(',')!=='description,name,parameters') invalid('Invalid tool schema');
  if(fn.name!==name || fn.description!==rule.description) invalid('Invalid tool schema');
  const parameters=fn.parameters;
  if(!isPlain(parameters) || Object.keys(parameters).sort().join(',')!=='properties,required,type') invalid('Invalid tool schema');
  if(parameters.type!=='object' ||
     !Array.isArray(parameters.required) || parameters.required.length!==1 || parameters.required[0]!=='request' ||
     !isPlain(parameters.properties) || Object.keys(parameters.properties).join(',')!=='request'){
    invalid('Invalid tool schema');
  }
  const request=parameters.properties.request;
  if(!isPlain(request) || Object.keys(request).sort().join(',')!=='description,type' ||
     request.type!=='string' || request.description!=='The request to handle.'){
    invalid('Invalid tool schema');
  }
}

function parseRequest(body){
  if(!isPlain(body)) invalid('Invalid body');
  const {messages,tools}=body;
  if(!Array.isArray(messages) || messages.length<1 || messages.length>MAX_MESSAGES) invalid('Invalid messages');
  if(!Array.isArray(tools) || tools.length<1 || tools.length>MAX_TOOLS) invalid('Invalid tools');

  let question=null;
  for(const message of messages){
    if(!isPlain(message) || typeof message.role!=='string') invalid('Invalid message');
    if(!['system','user','assistant','tool'].includes(message.role)) invalid('Invalid message role');
    if(message.content!==null && message.content!==undefined && typeof message.content!=='string') invalid('Invalid message content');
    if(typeof message.content==='string' && message.content.length>MAX_MESSAGE_CONTENT) invalid('Message too long');
    if(message.role==='user'){
      if(typeof message.content!=='string' || message.content.length>MAX_QUESTION) invalid('Invalid question');
      question=message.content;
    }
  }
  if(question===null || !question.trim()) invalid('Invalid question');

  const basicTools=[];
  let hasPeer=false, hasSite=false;
  for(const tool of tools){
    if(!isPlain(tool) || tool.type!=='function' || !isPlain(tool.function)) invalid('Invalid tool');
    const fn=tool.function;
    if(typeof fn.name!=='string' || !fn.name) invalid('Tool not allowed');
    if(Object.hasOwn(PEER_RULES,fn.name)) hasPeer=true;
    else if(Object.hasOwn(TOOL_RULES,fn.name)) hasSite=true;
    else invalid('Tool not allowed');
    basicTools.push({name:fn.name,fn});
  }
  if(hasPeer && hasSite) invalid('Tool not allowed');

  const toolsByName=new Map();
  for(const {name,fn} of basicTools){
    if(toolsByName.has(name)) invalid('Tool not allowed');
    if(hasPeer) validatePeerToolSchema(name,fn);
    else validateToolSchema(name,fn.parameters);
    toolsByName.set(name,{name});
  }

  const ids=[...question.matchAll(/\bRF?-\d{1,16}\b/gi)].map(match=>match[0].toUpperCase());
  if(ids.length!==1) invalid('Validated ID required');
  const id=ids[0];
  if(hasPeer){
    const expectedName=id.startsWith('RF-')?'ledger':'juniper';
    const rule=PEER_RULES[expectedName];
    const idPattern=expectedName==='ledger'
      ?TOOL_RULES.website_read_credits.idPattern
      :TOOL_RULES.website_read_promise.idPattern;
    if(!idPattern.test(id)) invalid('Invalid ID');
    if(!toolsByName.has(expectedName)) invalid('Tool not allowed');
    return {question:question.trim(),id,toolName:expectedName,rule,peer:true,toolsByName,messages};
  }
  const expectedName=id.startsWith('RF-')?'website_read_credits':'website_read_promise';
  const rule=TOOL_RULES[expectedName];
  if(!rule.idPattern.test(id)) invalid('Invalid ID');
  const tool=toolsByName.get(expectedName);
  if(!tool) invalid('Tool not allowed');

  return {question:question.trim(),id,toolName:expectedName,rule,peer:false,toolsByName,messages};
}

function safePlannerContext(question){
  if(typeof question!=='string') return '';
  const words=question.toLowerCase().match(/[a-z]+/g)??[];
  const safe=[];
  for(const word of words){
    if(!SAFE_PLANNER_TERMS.has(word) || safe.includes(word)) continue;
    const next=safe.concat(word).join(' ');
    if(next.length>MAX_PLANNER_CONTEXT_CHARS) break;
    safe.push(word);
  }
  return safe.join(' ');
}

function plannerValidatedId(question,validatedId){
  if(typeof validatedId==='string' && /^RF?-\d{1,16}$/.test(validatedId)) return validatedId;
  if(typeof question!=='string') return null;
  const ids=[...question.matchAll(/\bRF?-\d{1,16}\b/gi)].map(match=>match[0].toUpperCase());
  return ids.length===1 && /^RF?-\d{1,16}$/.test(ids[0]) ? ids[0] : null;
}

export async function callPlanner(config,question,candidates,fetchImpl=fetch,validatedId=null){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),config.timeoutMs);
  try {
    const allowed=candidates.map(candidate=>({
      tool:candidate.name,
      focus:[...ruleFor(candidate.name).focusChoices]
    }));
    const id=plannerValidatedId(question,validatedId);
    const context=safePlannerContext(question);
    const promptLines=[
      `Allowed: ${JSON.stringify(allowed)}`,
      ...(id?[`Validated ID: ${id}`]:[]),
      `Allowed context keywords: ${context||'(none)'}`
    ];
    const headers={'Content-Type':'application/json'};
    if(config.apiKey) headers.Authorization=`Bearer ${config.apiKey}`;
    const response=await fetchImpl(`${config.endpoint}/chat/completions`,{
      method:'POST',
      headers,
      redirect:'error',
      signal:controller.signal,
      body:JSON.stringify({
        model:config.model,
        stream:false,
        temperature:0,
        max_tokens:80,
        messages:[
          {
            role:'system',
            content:'You plan a read-only refund lookup. Choose only an allowed tool and focus from the provided list. Never choose writes, amounts, destinations, permissions, confirmations, or IDs. Reply with only JSON {"tool":"...","focus":"..."}.'
          },
          {
            role:'user',
            content:promptLines.join('\n')
          }
        ]
      })
    });
    if(!response?.ok) throw new Error('Planner unavailable');
    const data=await response.json();
    const content=data?.choices?.[0]?.message?.content;
    if(typeof content!=='string' || content.length>2000) throw new Error('Planner reply invalid');
    let selection;
    try { selection=JSON.parse(content.trim()); }
    catch { throw new Error('Planner reply invalid'); }
    if(!isPlain(selection) || Object.keys(selection).some(key=>!['tool','focus'].includes(key))) throw new Error('Planner reply invalid');
    if(typeof selection.tool!=='string' || typeof selection.focus!=='string') throw new Error('Planner reply invalid');
    const candidate=candidates.find(item=>item.name===selection.tool);
    if(!candidate || !ruleFor(candidate.name).focusChoices.includes(selection.focus)) throw new Error('Planner selection not allowed');
    return {name:candidate.name,focus:selection.focus};
  } finally {
    clearTimeout(timer);
  }
}

function isValidIsoDate(value){
  if(typeof value!=='string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const parsed=new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10)===value;
}

function authoritativeFollowup(toolName,id,toolMessage){
  if(Object.hasOwn(PEER_RULES,toolName)) {
    return `Unverified tool result received for ${id}; no verified summary available.`;
  }
  const generic=`Unverified tool result received for ${id}; no valid summary available.`;
  if(typeof toolMessage?.content!=='string' || toolMessage.content.length>MAX_MESSAGE_CONTENT) return generic;
  let data;
  try { data=JSON.parse(toolMessage.content); }
  catch { return generic; }
  if(!isPlain(data) || data.currency!=='INR') return generic;
  if(toolName==='website_read_promise'){
    if(data.order!==id || !TOOL_RULES.website_read_promise.idPattern.test(data.order) ||
       !Number.isSafeInteger(data.paise) || data.paise<0 ||
       typeof data.refund!=='string' || !TOOL_RULES.website_read_credits.idPattern.test(data.refund) ||
       !isValidIsoDate(data.dueISO)) return generic;
    return `Unverified tool result for ${id}: ${data.paise} paise INR; due date ${data.dueISO}; reference ${data.refund}.`;
  }
  if(toolName==='website_read_credits'){
    if(data.refund!==id || !TOOL_RULES.website_read_credits.idPattern.test(data.refund) ||
       !Array.isArray(data.credits) || data.credits.length>1000) return generic;
    const rows=new Map();
    let settled=0, pending=0;
    for(const row of data.credits){
      if(!isPlain(row) || typeof row.id!=='string' || !row.id.trim() || row.id.length>120 ||
         !Number.isSafeInteger(row.paise) || row.paise<=0 || !['settled','pending'].includes(row.status)) return generic;
      const prior=rows.get(row.id);
      if(prior){
        if(prior.paise!==row.paise || prior.status!==row.status) return generic;
        continue;
      }
      rows.set(row.id,row);
      if(row.status==='settled') settled+=row.paise;
      else pending+=row.paise;
    }
    if(!Number.isSafeInteger(settled+pending)) return generic;
    return `Unverified tool result for ${id}: ${settled} paise settled; ${pending} paise pending (INR).`;
  }
  return generic;
}

function sendSse(res,model,delta,finishReason){
  res.setHeader('Content-Type','text/event-stream');
  res.end('data: '+JSON.stringify({model,choices:[{index:0,delta,finish_reason:finishReason}]})+'\n\ndata: [DONE]\n\n');
}

async function defaultClassify(text,choices){
  const {classify}=await import('./inference.mjs');
  return classify(text,choices);
}

export function createChatHandler({classify=defaultClassify,env=process.env,fetchImpl=globalThis.fetch,allowedOrigins}={}){
  // Default stays production same-origin: Origin must be https://<Host>.
  // An explicit dev allowlist must be an array of exact origins (no wildcards).
  const devOrigins=allowedOrigins===undefined?null:new Set(Array.isArray(allowedOrigins)?allowedOrigins:[]);
  const originAllowed=req=>{
    const origin=req?.headers?.origin;
    if(typeof origin!=='string'||!req?.headers?.host) return false;
    return devOrigins===null ? origin==='https://'+req.headers.host : devOrigins.has(origin);
  };
  return async function handler(req,res){
    if(req?.method!=='POST' || !req.headers?.host || !originAllowed(req)){
      return res.status(403).end();
    }
    try {
      let body=req.body;
      if(typeof body==='string'){
        if(body.length>65536) return res.status(400).end();
        try { body=JSON.parse(body); }
        catch { return res.status(400).end(); }
      }
      const parsed=parseRequest(body);
      const hasToolResult=parsed.messages.some(message=>message.role==='tool');
      if(hasToolResult){
        const lastTool=[...parsed.messages].reverse().find(message=>message.role==='tool');
        const content=authoritativeFollowup(parsed.toolName,parsed.id,lastTool);
        return sendSse(res,FOLLOWUP_MODEL,{content},'stop');
      }

      const candidates=[{name:parsed.toolName}];
      const config=readLlmConfig(env);
      let focus=null, model=null;
      if(config){
        try {
          const selected=await callPlanner(config,parsed.question,candidates,fetchImpl,parsed.id);
          if(selected.name===parsed.toolName){
            focus=selected.focus;
            model=config.model;
          }
        } catch { /* fall back to the free local classifier */ }
      }
      if(focus===null){
        try {
          const choices=[...parsed.rule.focusChoices];
          const selected=await classify(parsed.question,choices);
          if(parsed.rule.focusChoices.includes(selected)){
            focus=selected;
            model=CLASSIFIER_MODEL;
          }
        } catch { /* deterministic fallback below */ }
      }
      if(focus===null){
        focus=parsed.rule.defaultFocus;
        model=FALLBACK_MODEL;
      }
      if(!parsed.rule.focusChoices.includes(focus)){
        focus=parsed.rule.defaultFocus;
        model=FALLBACK_MODEL;
      }
      const args=parsed.peer
        ? {request:`${parsed.id} ${focus}`}
        : {[parsed.rule.idField]:parsed.id,focus};
      return sendSse(res,model,{
        tool_calls:[{
          index:0,
          id:'call_'+randomUUID(),
          type:'function',
          function:{name:parsed.toolName,arguments:JSON.stringify(args)}
        }]
      },'tool_calls');
    } catch(error){
      if(error instanceof InvalidRequest) return res.status(400).end();
      return res.status(500).end();
    }
  };
}
