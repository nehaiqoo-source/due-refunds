import ort from 'onnxruntime-node';
import {readFileSync} from 'node:fs';
const vocab=new Map(readFileSync('model/vocab.txt','utf8').split(/\r?\n/).map((v,i)=>[v,i]));
let session,examples;
function tokenize(text){
  const ids=[101];
  for(const word of text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').match(/[\p{L}\p{N}]+|[^\s]/gu)||[]){
    let start=0;
    while(start<word.length){
      let end=word.length,id;
      while(end>start){
        id=vocab.get((start?'##':'')+word.slice(start,end));
        if(id!==undefined)break;
        end--;
      }
      ids.push(id??100);
      start=end>start?end:word.length;
    }
  }
  return [...ids.slice(0,95),102];
}
async function embed(text){
  const ids=tokenize(text);
  session??=ort.InferenceSession.create('model/model.onnx',{intraOpNumThreads:1,interOpNumThreads:1});
  const tensor=a=>new ort.Tensor('int64',BigInt64Array.from(a,BigInt),[1,ids.length]);
  const out=await (await session).run({input_ids:tensor(ids),attention_mask:tensor(ids.map(()=>1)),token_type_ids:tensor(ids.map(()=>0))});
  const v=new Float32Array(384);
  out.last_hidden_state.data.forEach((n,i)=>v[i%384]+=n);
  const norm=Math.hypot(...v);
  return v.map(n=>n/norm);
}
const labels={
 amount:'How much money was promised for the refund?',
 date:'When is the refund due? What is the deadline?',
 reference:'What is the refund reference or transaction ID?',
 status:'What is the order status? Has my refund arrived?',
 summary:'Show my refund details and payment records',
 pending:'What is pending or still processing?',
 settled:'How much has been credited and settled?',
 trace:'Please trace the missing balance of a partial refund.',
 delay:'The entire payment is late. When will it arrive?'
};
export async function classify(text,choices){
  examples??=Promise.all(Object.values(labels).map(embed));
  const v=await embed(text);
  const vectors=await examples;
  const score=k=>vectors[Object.keys(labels).indexOf(k)].reduce((sum,x,i)=>sum+x*v[i],0);
  return choices.sort((a,b)=>score(b)-score(a))[0];
}
