import {parseTable,pdfRows} from './statement.js';
export async function email(file){
  if(file.size>1000000||!/[.](txt|eml)$/i.test(file.name))throw Error();
  if(/\.txt$/i.test(file.name))return file.text();
  const {default:Mail}=await import('./mime/postal-mime.js');
  const {htmlToText}=await import('./mime/text-format.js');
  const mail=await new Mail().parse(await file.arrayBuffer());
  return mail.text||htmlToText(mail.html||'');
}
export async function readStatement(file){
  if(file.size>10000000)throw Error();
  if(/\.csv$/i.test(file.name)){
    const parsed=window.Papa.parse(await file.text(),{skipEmptyLines:'greedy',delimitersToGuess:[',',';','\t','|']});
    if(parsed.errors.some(e=>e.type==='Quotes'))throw Error();
    return parseTable(parsed.data);
  }
  if(!/\.pdf$/i.test(file.name))throw Error();
  const pdf=await import('./mime/pdf.js');
  pdf.GlobalWorkerOptions.workerSrc='/mime/pdf.worker.js';
  const task=pdf.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,useWorkerFetch:false});
  try{
    const doc=await task.promise;
    if(doc.numPages>60)throw Error();
    const rows=[];
    for(let n=1;n<=doc.numPages;n++){
      const page=await doc.getPage(n);
      const {items}=await page.getTextContent();
      const lines=[];
      for(const item of items.filter(i=>i.str?.trim()).sort((a,b)=>b.transform[5]-a.transform[5])){
        const y=item.transform[5];
        if(!lines.length||Math.abs(lines.at(-1)[0].y-y)>2)lines.push([]);
        lines.at(-1).push({str:item.str.trim(),x:item.transform[4],y,width:item.width});
      }
      for(const line of lines)line.sort((a,b)=>a.x-b.x);
      rows.push(...pdfRows(lines).map(row=>({...row,page:n})));
      page.cleanup();
    }
    return rows;
  }finally{await task.destroy()}
}
