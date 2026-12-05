// @vitest-environment node
import {describe,expect,it,vi} from 'vitest';
const {DatabaseSync}=process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
import {readFileSync} from 'node:fs';
import {onRequestPost} from '../../api/property-detail-check';

vi.mock('../auth',()=>({
 authorize:async()=>({ok:true,actor:'owner'}),
 jsonResponse:(body:unknown,status=200)=>Response.json(body,{status})
}));
vi.mock('../unified-properties',()=>({liveGet:async()=>({canonical_id:'synthetic'})}));

describe('owner property research with a disconnected PC',()=>{
 it('saves once, returns the same request ID, and preserves a hold',async()=>{
  const db=new DatabaseSync(':memory:');
  try{
   db.exec(readFileSync(new URL('../../../property-detail-check-v1.sql',import.meta.url),'utf8'));
   const env={HIRO_DATA:{prepare:(sql:string)=>{
    const query=db.prepare(sql);
    const stmt={
     bind:(...params:string[])=>({all:async()=>({success:true,results:query.all(...params)})}),
     all:async()=>({success:true,results:query.all()})
    };
    return stmt;
   }}};
   const send=()=>onRequestPost({request:new Request('https://example.test/api/property-detail-check',{
    method:'POST',headers:{origin:'https://example.test','content-type':'application/json'},
    body:JSON.stringify({key:'synthetic',id:'synthetic',source:'property'})
   }),env} as never);
   const first=await send();
   expect(first.status).toBe(202);
   const initial=await first.json();
   expect(initial).toMatchObject({status:'queued',duplicate:false,workerOnline:false});
   expect(db.prepare('SELECT count(*) AS n FROM property_detail_requests').get()?.n).toBe(1);
   expect(await (await send()).json()).toMatchObject({requestId:initial.requestId,duplicate:true,workerOnline:false});
   db.exec("UPDATE property_detail_requests SET status='hold'");
   expect(await (await send()).json()).toMatchObject({requestId:initial.requestId,status:'hold',duplicate:true});
   expect(db.prepare('SELECT count(*) AS n FROM property_detail_requests').get()?.n).toBe(1);
  }finally{db.close()}
 });
});
