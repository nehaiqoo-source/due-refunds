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
