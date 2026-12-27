export async function service(action,key,details={}){
  const url=location.hostname==='127.0.0.1'?'http://127.0.0.1:4314/api/connected':'/api/connected';
  const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,key,...details}),cache:'no-store'});
  if(!response.headers.get('content-type')?.includes('application/json'))throw Error('Juniper is unavailable. Try again.');
  const value=await response.json();
  if(!response.ok)throw Error(value.error||'Request failed.');
  return value;
}
