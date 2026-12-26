import {paise,promiseDetails} from './statement.js';

export function invoiceFields(text){
  const amounts=new Set();
  for(const line of text.split(/\r?\n/)){
    const found=line.match(/^\s*(?:grand total|invoice (?:amount|total|value)|total(?: amount| paid)?|amount paid|net payable)\s*[:=-]?\s*((?:INR|Rs\.?|₹)?\s*[\d,.]+)\s*$/i);
    if(found&&paise(found[1]))amounts.add(paise(found[1]));
  }
  const number=text.match(/\b(?:invoice|bill|order)\s*(?:no\.?|id|number|#)\s*[:#-]?\s*([\w/-]{3,60})/i)?.[1];
  return {seller:promiseDetails(text).merchant,number:number||'',paid:amounts.size===1?String([...amounts][0]/100):''};
}

export async function scan(file,progress,signal){
  if(file.size>10000000)throw Error();
  let worker;
  const check=()=>signal.throwIfAborted();
  async function ocr(canvas){
    check();
    progress('Reading the image on this device…');
    if(!worker){
      await import('./mime/ocr.js');
      check();
      worker=await window.Tesseract.createWorker('eng',1,{
        workerPath:'/mime/ocr-worker.js',workerBlobURL:false,corePath:'/mime/ocr-core.js',
        langPath:location.origin+'/mime',cacheMethod:'none',logger:info=>{
          if(!signal.aborted&&info.status==='recognizing text')progress('Reading text · '+Math.round(info.progress*100)+'%');
        }
      });
    }
    check();
    const {data}=await worker.recognize(canvas);
    return data.text;
  }
  try{
    if(/\.(png|jpe?g|webp)$/i.test(file.name)){
      const bitmap=await createImageBitmap(file);
      try{
        const scale=Math.min(2,2600/Math.max(bitmap.width,bitmap.height));
        const canvas=document.createElement('canvas');
        canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
        return await ocr(canvas);
      }finally{bitmap.close()}
    }
    if(!/\.pdf$/i.test(file.name))throw Error();
    const pdf=await import('./mime/pdf.js');
    pdf.GlobalWorkerOptions.workerSrc='/mime/pdf.worker.js';
    const task=pdf.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,useWorkerFetch:false});
    try{
      const doc=await task.promise;
      if(doc.numPages>5)throw Error();
      const pages=[];
      for(let i=1;i<=doc.numPages;i++){
        check();
        const page=await doc.getPage(i);
        const {items}=await page.getTextContent();
        let text=items.map(t=>(t.str||'')+(t.hasEOL?'\n':' ')).join('');
        if(text.trim().length<16||!/[0-9]/.test(text)){
          const base=page.getViewport({scale:1});
          const viewport=page.getViewport({scale:Math.min(3,2600/Math.max(base.width,base.height))});
          const canvas=document.createElement('canvas');
          canvas.width=viewport.width;canvas.height=viewport.height;
          await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
          text=await ocr(canvas);
        }
        pages.push(text);page.cleanup();
      }
      return pages.join('\n');
    }finally{await task.destroy()}
  }finally{if(worker)await worker.terminate()}
}
