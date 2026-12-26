import {registerActions as registerStore} from './bridge/bridge-actions.js';
export function registerActions(actions){
  registerStore({register(definition){
    actions.register({...definition,availability:'local-only',callerOrigins:[]});
  }});
}
