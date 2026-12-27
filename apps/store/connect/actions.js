import {service} from '../service.js';
import {money,evidenceFor,check} from '/shared/v4.mjs';
const access={type:'string',minLength:64,maxLength:64};
const policy={callerOrigins:['http://127.0.0.1:4310'],availability:'top-level'};
export function registerActions(actions){
  actions.register({...policy,name:'read_order',effect:'read',description:'Read one approved order using its private access key.',
    inputSchema:{type:'object',properties:{key:access},required:['key'],additionalProperties:false},
    execute:({key})=>service('read',key)});
  actions.register({...policy,name:'submit_request',effect:'write',confirmsInWindow:true,
    description:'Ask the merchant to trace an unmatched amount after customer approval.',
    inputSchema:{type:'object',properties:{key:access,order:{type:'string'},version:{type:'integer'},credits:{type:'array',maxItems:100,items:{type:'object',properties:{amount:{type:'integer'},date:{type:'string'}},required:['amount','date'],additionalProperties:false}}},required:['key','order','version','credits'],additionalProperties:false},
    async execute({key,order,version,credits}){
      const row=await service('read',key);
      check(row.order===order&&row.version===version&&!row.ticket,'Refresh the order first.');
      const evidence=evidenceFor(row,credits);
      check(evidence.gap>0);
      const $=id=>document.getElementById(id);
      $('title').textContent='Review request';
      $('details').textContent=[row.merchant+' · '+order+' · '+row.reference,'Promised '+money(row.promised)+' by '+row.due,...credits.map(c=>c.date+' · '+money(c.amount)),'Selected '+money(evidence.total),'Please trace the remaining '+money(evidence.gap)+' and share the payment reference.'].join('\n');
      $('review').hidden=false;
      await new Promise((resolve,reject)=>{
        $('confirm').onclick=()=>{$('confirm').disabled=$('cancel').disabled=true;resolve()};
        $('cancel').onclick=()=>reject(Error('Cancelled'));
      });
      return (await service('submit',key,{order,version,credits})).row;
    }});
}
