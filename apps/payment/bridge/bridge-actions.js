import {ledger} from '../demo.js';
import {creditsFor} from '/shared/scenarios.js';
import {totals} from '/shared/reconcile.js';
export function registerActions(actions){
  actions.register({
    name:'read_credits', description:'Read credits for a single refund reference.',
    effect:'read',availability:'bridge',callerOrigins:['http://127.0.0.1:4310','http://127.0.0.1:4311'],
    inputSchema:{type:'object',properties:{focus:{type:'string'},refund:{type:'string',description:'Exact refund reference including dash'}},required:['refund'],additionalProperties:false},
    async execute({refund,focus='summary'}){
      const data=refund==='RF-82'?await ledger():creditsFor(refund);
      if(data.refund!==refund) throw Error('Unknown refund');
      const {rows}=totals(data);
      return {...data,focus,credits:rows};
    }
  });
}
