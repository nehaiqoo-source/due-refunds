import {cpSync} from 'node:fs';
const dir=new URL('../apps/shopper/mime/',import.meta.url);
const lib=new URL('../node_modules/postal-mime/',import.meta.url);
cpSync(new URL('dist/esm/',lib),dir,{recursive:true,filter:path=>!path.endsWith('.map')});
cpSync(new URL('LICENSE.txt',lib),new URL('LICENSE.txt',dir));
for(const [path,name] of [
  ['papaparse/papaparse.min.js','csv.js'],['papaparse/LICENSE','csv-license.txt'],
  ['pdfjs-dist/build/pdf.min.mjs','pdf.js'],['pdfjs-dist/build/pdf.worker.min.mjs','pdf.worker.js'],
  ['pdfjs-dist/LICENSE','pdf-license.txt']
])cpSync(new URL('../node_modules/'+path,import.meta.url),new URL(name,dir));
for(const [path,name] of [
  ['pdf-lib/dist/pdf-lib.min.js','report-lib.js'],['pdf-lib/LICENSE.md','report-license.txt'],
  ['tesseract.js/dist/tesseract.min.js','ocr.js'],['tesseract.js/dist/worker.min.js','ocr-worker.js'],
  ['tesseract.js/dist/worker.min.js.LICENSE.txt','ocr-worker.js.LICENSE.txt'],
  ['tesseract.js/dist/tesseract.min.js.LICENSE.txt','ocr.js.LICENSE.txt'],
  ['tesseract.js/LICENSE.md','ocr-license.txt'],['tesseract.js-core/LICENSE','core-license.txt'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js','ocr-core.js'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz','eng.traineddata.gz']
])cpSync(new URL('../node_modules/'+path,import.meta.url),new URL(name,dir));
// Keep one source for the statement reader and the locally hosted browser libraries.
for(const site of ['store','payment']){
  const base=new URL('../apps/'+site+'/',import.meta.url);
  for(const file of site==='payment'?['csv.js','csv-license.txt','pdf.js','pdf.worker.js','pdf-license.txt']:['csv.js','csv-license.txt']){
    cpSync(new URL(file,dir),new URL('mime/'+file,base));
  }
  for(const file of site==='payment'?['files.js','statement.js','pdf-access.js']:['statement.js']){
    cpSync(new URL('../apps/shopper/'+file,import.meta.url),new URL('reader/'+file,base));
  }
}
