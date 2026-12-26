import {cpSync} from 'node:fs';
const dir=new URL('../apps/shopper/mime/',import.meta.url);
const lib=new URL('../node_modules/postal-mime/',import.meta.url);
cpSync(new URL('dist/esm/',lib),dir,{recursive:true,filter:path=>!path.endsWith('.map')});
cpSync(new URL('LICENSE.txt',lib),new URL('LICENSE.txt',dir));
