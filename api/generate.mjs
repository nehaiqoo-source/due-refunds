import {run} from './chat/completions.mjs';
export default function handler(req,res){return run(req,res,true)}
