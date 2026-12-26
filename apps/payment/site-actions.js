import {registerActions as registerLedger} from './bridge/bridge-actions.js';
export function registerActions(actions){
  registerLedger({register(definition){
    actions.register({...definition,availability:'local-only',callerOrigins:[]});
  }});
}
