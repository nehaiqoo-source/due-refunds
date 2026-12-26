// Each PDF.js task gets a fresh prompt. Never reuse a password across files.
let prompts=Promise.resolve();

function ask(label,retry,signal){
  return new Promise(resolve=>{
    if(signal.aborted)return resolve(null);
    const dialog=document.querySelector('#pdfAccess');
    const field=dialog.querySelector('input');
    const listeners=new AbortController();
    const options={signal:listeners.signal};
    dialog.querySelector('h2').textContent='Unlock '+label;
    dialog.querySelector('[role=alert]').textContent=retry?'That password didn’t work. Check it and try again.':'';
    const finish=value=>{
      listeners.abort();
      field.value='';
      dialog.close();
      resolve(value);
    };
    const cancel=()=>finish(null);
    const submit=()=>{if(field.value.length)finish(field.value);else field.focus()};
    field.addEventListener('keydown',event=>{
      if(event.key==='Enter'&&!event.isComposing){event.preventDefault();submit()}
    },options);
    dialog.querySelector('#unlock').addEventListener('click',submit,options);
    dialog.querySelector('#dismiss').addEventListener('click',cancel,options);
    dialog.addEventListener('cancel',event=>{event.preventDefault();cancel()},options);
    signal.addEventListener('abort',cancel,options);
    dialog.showModal();
    field.focus();
  });
}

export class UnlockCancelled extends Error {}
export async function openPdf(file,label,signal){
  const pdf=await import('./mime/pdf.js');
  pdf.GlobalWorkerOptions.workerSrc='/mime/pdf.worker.js';
  const data=new Uint8Array(await file.arrayBuffer());
  signal.throwIfAborted();
  const task=pdf.getDocument({data,isEvalSupported:false,useWorkerFetch:false});
  let cancelled=false;
  task.onPassword=(update,reason)=>{
    prompts=prompts.then(async()=>{
      const password=await ask(label,reason===pdf.PasswordResponses.INCORRECT_PASSWORD,signal);
      if(password===null||signal.aborted){
        cancelled=true;
        update(new UnlockCancelled());
      }else update(password);
    }).catch(()=>update(new Error('Unable to open PDF')));
  };
  try{
    const doc=await task.promise;
    signal.throwIfAborted();
    return {task,doc};
  }catch(error){
    await task.destroy();
    if(cancelled)throw new UnlockCancelled();
    throw error;
  }
}
