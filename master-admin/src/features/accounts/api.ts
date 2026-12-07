export type Account = {id:string; name:string; email:string; role:'admin'|'agent'};

export async function adminRequest<T>(path:string, body?:object):Promise<T> {
  const response=await fetch('/v1/admin/'+path,{
    method:body?'POST':'GET', credentials:'same-origin', cache:'no-store',
    headers:body?{'Content-Type':'application/json'}:undefined,
    body:body?JSON.stringify(body):undefined,
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Object.assign(new Error(typeof data.message==='string'?data.message:'Could not reach Npay.'),{status:response.status});
  return data as T;
}
