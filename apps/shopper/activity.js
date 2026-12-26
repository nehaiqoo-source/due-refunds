const dialog=document.querySelector('dialog');
const list=document.querySelector('#events');
document.querySelector('#history').onclick=()=>dialog.showModal();
document.querySelector('#close').onclick=()=>dialog.close();
export function activity(title,step,meta){
  if(step){
    document.querySelectorAll('.order li').forEach((li,i)=>{
      li.className=i+1===step?'current':i+1<step?'done':'';
      if(i+1===step)li.setAttribute('aria-current','step');
      else li.removeAttribute('aria-current');
    });
  }
  const item=document.createElement('li'), time=document.createElement('time');
  const at=meta?.observedAt;
  if(at){
    time.dateTime=at;
    time.textContent=at;
  }else{
    const now=new Date();
    time.dateTime=now.toISOString();
    time.textContent=now.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
  }
  item.append(time,title);
  if(meta?.detail){
    const detail=document.createElement('span');
    detail.className='event-detail';
    detail.textContent=meta.detail;
    item.append(detail);
  }
  list.prepend(item);
  if(list.children.length>40)list.lastChild.remove();
}
