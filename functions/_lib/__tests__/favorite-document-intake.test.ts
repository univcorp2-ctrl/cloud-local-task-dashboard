import {expect,it,vi} from 'vitest';
import {onRequestPost} from '../../api/property-favorites';

vi.mock('../unified-properties',()=>({liveGet:async()=>({canonical_id:'canonical',name:'fixture'})}));

it('saves a favorite and its one document-history request in the same batch',async()=>{
 const origin='https://example.test';
 const token='fixture-owner-key-at-least-24-characters';
 const request=new Request(origin+'/api/property-favorites',{
  method:'POST',headers:{Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({key:'canonical',id:'source',source:'property',selected:true,expectedRevision:0}),
 });
 const row={favorite_key:'canonical',selected:1,revision:1,document_request_status:'history_pending'};
 const batch=vi.fn(async()=>[]);
 const db={prepare:(sql:string)=>({bind:(...args:unknown[])=>({
  sql,args,all:async()=>({success:true,results:sql.includes('LEFT JOIN')?[row]:[]}),
 })}),batch};
 const result=await onRequestPost({request,env:{TCC_ACCESS_TOKEN:token,HIRO_DATA:db}} as never);
 expect(result.status).toBe(200);
 expect(await result.json()).toEqual({row});
 expect(batch).toHaveBeenCalledWith([
  expect.objectContaining({sql:expect.stringContaining('INSERT INTO property_favorites')}),
  expect.objectContaining({sql:expect.stringContaining('INSERT INTO property_favorite_document_requests'),args:['canonical',1]}),
 ]);
});

it('also queues the history check when importing a new legacy favorite',async()=>{
 const origin='https://example.test',token='fixture-owner-key-at-least-24-characters';
 const request=new Request(origin+'/api/property-favorites',{
  method:'POST',headers:{Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({key:'canonical',id:'source',source:'property',selected:true,expectedRevision:0,legacyImport:true}),
 });
 const row={favorite_key:'canonical',selected:1,revision:1,document_request_status:'history_pending'};
 const batch=vi.fn(async()=>[]);
 const db={prepare:(sql:string)=>({bind:(...args:unknown[])=>({sql,args,all:async()=>({success:true,results:sql.includes('LEFT JOIN')?[row]:[]})})}),batch};
 const result=await onRequestPost({request,env:{TCC_ACCESS_TOKEN:token,HIRO_DATA:db}} as never);
 expect(result.status).toBe(200);
 expect(batch).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({sql:expect.stringContaining('INSERT INTO property_favorite_document_requests')})]));
});
