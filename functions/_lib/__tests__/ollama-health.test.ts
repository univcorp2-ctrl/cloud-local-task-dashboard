import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {onRequestGet,onRequestPost} from '../../api/ollama-health';
import {onRequestGet as legacyGet} from '../../api/ollama-monitor';

const valid = 't'.repeat(30);
const time = '2026-12-20T06:50:00.000Z';
let stored: unknown;
const env = {TCC_AGENT_TOKEN:valid, TCC_STATE:{get:async()=>stored, put:async(_:string,v:string)=>{stored=JSON.parse(v);}}};
const call = (fn:typeof onRequestPost, opts:RequestInit={}) => fn({env, request:new Request('https://example.com/api/ollama-health', opts)} as never);
const post = (body:unknown, token=valid) => call(onRequestPost,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body)});
beforeEach(()=>{stored=null; vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-20T07:00:00Z'));});
afterEach(()=>vi.useRealTimers());

test('anonymous reads expose only status and source timestamp and are never cached', async()=>{
  expect((await post({status:'ok',updatedAt:time})).status).toBe(200);
  const r=await call(onRequestGet);
  expect(r.headers.get('Cache-Control')).toContain('no-store');
  expect(await r.json()).toEqual({status:'ok',updatedAt:time});
});
test('rejects unauthenticated or excessive data with no mutation',async()=>{
  expect((await post({status:'ok',updatedAt:time},'invalid')).status).toBe(403);
  expect((await post({status:'ok',updatedAt:time,error:'private'})).status).toBe(400);
  expect((await post({status:'unknown',updatedAt:time})).status).toBe(400);
  expect((await post({status:'ok',updatedAt:'2026-12-20T07:02:00.000Z'})).status).toBe(400);
  expect(stored).toBeNull();
});
test('rejects old replays and shows stale when the original data gets old', async()=>{
  await post({status:'ok', updatedAt:time});
  expect(await (await post({status:'error',updatedAt:'2026-12-20T06:49:00.000Z'})).json()).toEqual({ok:true,applied:false});
  vi.setSystemTime(new Date('2026-12-20T08:00:00Z'));
  expect(await (await call(onRequestGet)).json()).toEqual({status:'stale',updatedAt:time});
});
test('when never reported, shows unknown without fabricating a time', async()=>{
  expect(await (await call(onRequestGet)).json()).toEqual({status:'unknown',updatedAt:null});
});

test('the legacy URL uses the same strictly limited data path', async()=>{
  await post({status:'ok',updatedAt:time});
  expect(await (await call(legacyGet)).json()).toEqual({status:'ok',updatedAt:time});
});
