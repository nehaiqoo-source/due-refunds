const key='juniper.case.R-104';
export function ticket(){
  return JSON.parse(localStorage.getItem(key)||'null');
}
export function saveTicket(change){
  return navigator.locks.request(key,()=>{
    const next=change(ticket());
    if(next) localStorage.setItem(key,JSON.stringify(next));
    else localStorage.removeItem(key);
    return next;
  });
}
