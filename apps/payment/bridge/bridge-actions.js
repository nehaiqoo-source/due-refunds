import {ledger} from '../demo.js';
import {creditsFor} from '/shared/scenarios.js';
import {createDueCapability,registerDueCapability} from '/shared/due-connect.js';

export function registerActions(actions){
  return registerDueCapability(actions,createDueCapability({
    role:'ledger',
    callerOrigins:['http://127.0.0.1:4310','http://127.0.0.1:4311'],
    network:{url:'http://127.0.0.1:4312/ledger',label:'Ledger Bay'},
    read:({refund})=>refund==='RF-82'?ledger():creditsFor(refund)
  }));
}
