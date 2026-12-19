import {describe,expect,it} from 'vitest';
import {observationHeads} from '../property-observation';
import {archiveEvidenceStatus} from '../unified-property-render';
import {onRequestPost} from '../../api/kanashin-mcp';

function observationDb(){
 const calls:unknown[][]=[];
 const hash='a'.repeat(64);
 const db={prepare(sql:string){
  expect(sql).toContain("source='ai_observation'");
  expect(sql).not.toMatch(/SELECT \*|raw_json|INSERT|UPDATE/);
  return {bind(...args:unknown[]){calls.push(args);return {all:async()=>({success:true,results:[{property_id:args[0],row_hash:hash,status:'active',last_seen:'2026-12-19'}]})}}};
 }} as unknown as D1Database;
 return {db,calls,hash};
}

describe('bounded property evidence lookup and historical labels',()=>{
 it('returns only exact current heads, coalescing repeated keys and keeping missing keys separate',async()=>{
  const {db,calls,hash}=observationDb();
  const out=await observationHeads(db,{recordKeys:['suumo:123','suumo:123','other:456']});
  expect(calls).toHaveLength(1);
  expect(calls[0]).toHaveLength(2);
  expect(calls[0][0]).toMatch(/^aiobs:[a-f0-9]{64}$/);
  expect(out.items).toEqual([
   {recordKey:'suumo:123',exists:true,expectedRowHash:hash,lastSeen:'2026-12-19',status:'active'},
   {recordKey:'other:456',exists:false,expectedRowHash:'',lastSeen:null,status:null},
  ]);
 });
 it('rejects unbounded, malformed, or unexpected lookup arguments',async()=>{
  const {db,calls}=observationDb();
  await expect(observationHeads(db,{recordKeys:Array(21).fill('a:b')})).rejects.toThrow('invalid_record_keys');
  await expect(observationHeads(db,{recordKeys:['a/b']})).rejects.toThrow('invalid_key');
  await expect(observationHeads(db,{recordKeys:['a:b'],includeRaw:true})).rejects.toThrow('invalid_record_keys');
  expect(calls).toHaveLength(0);
 });
 it('keeps network review, ad closure, verified sale, and historical status separate',()=>{
  expect(archiveEvidenceStatus({result:'review'})).toContain('販売状況は要確認');
  expect(archiveEvidenceStatus({reason:'listing_ended',result:'active'})).toContain('掲載終了・成約未確認');
  expect(archiveEvidenceStatus({reason:'sold'})).toContain('成約確認済');
  expect(archiveEvidenceStatus({result:'active'})).toContain('売主在庫は未確認');
  expect(archiveEvidenceStatus()).toContain('保存分析');
 });
 it('keeps the MCP lookup behind existing auth and returns a compact result',async()=>{
  const {db,calls}=observationDb();
  const token='fixture-observation-mcp-token-for-unit-tests';
  const rpc={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'property_observation_heads',arguments:{recordKeys:['a:b']}}};
  const hit=(auth:boolean)=>onRequestPost({
   request:new Request('https://board.invalid/api/kanashin-mcp',{
    method:'POST',headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(rpc)
   }),env:{KANASHIN_MCP_TOKEN:token,TCC_STATE:{},HIRO_DATA:db},
  } as never);
  expect((await hit(false)).status).toBe(401);
  expect(calls).toHaveLength(0);
  const res=await hit(true);
  expect(res.status).toBe(200);
  const out=(await res.json())as{result:{content:{text:string}[]}};
  expect(JSON.parse(out.result.content[0].text).items[0].recordKey).toBe('a:b');
  expect(calls).toHaveLength(1);
 });
});
