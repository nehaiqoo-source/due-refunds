import {ticket} from '../tickets.js';
export function registerActions(actions) {
  actions.register({
    name:'read_promise', description:'Look up a refund. Choose focus based on the question.',
    effect:'read', availability:'bridge', callerOrigins:['http://127.0.0.1:4310'],
    inputSchema:{type:'object',properties:{
      order:{type:'string',description:'Exact order ID including the dash'},
      focus:{type:'string',enum:['amount','date','reference','status','summary']}
    },required:['order'],additionalProperties:false},
    async execute({order,focus='summary'}) {
      const response=await fetch('/order.json',{cache:'no-store'});
      if(!response.ok) throw Error('Store unavailable');
      const r=await response.json();
      if(order!==r.order || !Number.isSafeInteger(r.paise) || r.paise<0 ||
         ![r.refund,r.due,r.status].every(s=>typeof s==='string' && s.trim()))
        throw Error('No matching complete record');
      const t=ticket();
      return {...r,focus,ticket:t?{id:t.id,status:t.status,created:t.created,updated:t.updated}:null};
    }
  });
}
