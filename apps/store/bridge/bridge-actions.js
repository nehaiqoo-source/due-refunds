import {orderFor} from '/shared/scenarios.js';
import {ticket,loadTicket,isHosted} from '../tickets.js?v=3';
export function registerActions(actions) {
  actions.register({
    name:'read_promise', description:'Look up a refund. Choose focus based on the question.',
    effect:'read', availability:'bridge', callerOrigins:['http://127.0.0.1:4310'],
    inputSchema:{type:'object',properties:{
      order:{type:'string',description:'Exact order ID including the dash'},
      focus:{type:'string',enum:['amount','date','reference','status','summary']}
    },required:['order'],additionalProperties:false},
    async execute({order,focus='summary'}) {
      let r;
      if(order==='R-104'){
        const response=await fetch('/order.json',{cache:'no-store'});
        if(!response.ok) throw Error('Store unavailable');
        r=await response.json();
      } else r=orderFor(order);
      if(order!==r.order || !Number.isSafeInteger(r.paise) || r.paise<=0 ||
         !/^RF-\d+$/.test(r.refund) ||
         ![r.refund,r.due,r.status].every(s=>typeof s==='string' && s.trim()))
        throw Error('No matching complete record');
      if('originalPaise' in r || 'deductionPaise' in r){
        if(!Number.isSafeInteger(r.originalPaise) || !Number.isSafeInteger(r.deductionPaise) ||
           r.deductionPaise<0 || typeof r.deductionReason!=='string' || !r.deductionReason.trim() ||
           r.originalPaise-r.deductionPaise!==r.paise)
          throw Error('Invalid deduction');
      }
      const t=isHosted()?ticket(r.order,r.refund):await loadTicket(r.order,r.refund);
      return {...r,focus,ticket:t?{id:t.id,status:t.status,created:t.created,updated:t.updated}:null};
    }
  });
}
