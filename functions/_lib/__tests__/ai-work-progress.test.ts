import {describe,expect,it,vi} from 'vitest';
import {AI_WORK_PROGRESS_KEY,onRequest} from '../../api/ai-work-progress';

const origin='https://dashboard.example';
const owner='fixture-owner-access-for-private-test';
const agent='fixture-agent-access-for-private-test';
const checkedAt='2026-11-30T01:00:00Z';
const run=(get:ReturnType<typeof vi.fn>,token?:string,method='GET')=>onRequest({
 request:new Request(origin+'/api/ai-work-progress',{method,headers:token?{Authorization:'Bearer '+token}:{}}),
 env:{TCC_ACCESS_TOKEN:owner,TCC_AGENT_TOKEN:agent,TCC_STATE:{get}},
} as never) as Promise<Response>;

describe('owner-only AI work progress snapshot',()=>{
 it('never reads KV for anonymous, agent, or non-GET requests',async()=>{
  const get=vi.fn();
  expect((await run(get)).status).toBe(401);
  expect((await run(get,agent)).status).toBe(403);
  expect((await run(get,owner,'POST')).status).toBe(405);
  expect(get).not.toHaveBeenCalled();
 });
 it('projects only work table fields and returns private cache headers',async()=>{
  const get=vi.fn().mockResolvedValue(JSON.stringify({checkedAt,rows:[
   {title:'架空テスト',status:'確認中',assignee:'担当A',next:'原本を読む',due:'時期未確認',backup:'代替B',sourceLabel:'正本',sourceUrl:'https://app.notion.com/p/sample',privateSecret:'discard'},
   {title:'別件',sourceUrl:'https://drive.google.com/file/d/test/view?token=fake'},
   {title:'別件2',sourceUrl:'javascript:alert(1)'},
   {title:'別件3',sourceUrl:'https://app.notion.com.foreign.example/p/sample'},
  ]}));
  const r=await run(get,owner);
  expect(r.status).toBe(200);
  expect(r.headers.get('Cache-Control')).toContain('no-store');
  expect(r.headers.get('X-Robots-Tag')).toContain('noindex');
  expect(get).toHaveBeenCalledExactlyOnceWith(AI_WORK_PROGRESS_KEY);
  const result=await r.json() as {state:string;checkedAt:string;rows:Record<string,string>[]};
  expect(result.state).toBe('checked');
  expect(result.checkedAt).toBe(checkedAt);
  expect(result.rows[0]).toEqual({title:'架空テスト',status:'確認中',assignee:'担当A',next:'原本を読む',due:'時期未確認',backup:'代替B',sourceLabel:'正本',sourceUrl:'https://app.notion.com/p/sample'});
  expect(result.rows.slice(1).map(x=>x.sourceUrl)).toEqual(['','','']);
 });
 it('distinguishes missing, invalid, and verified empty from each other',async()=>{
  const absent=await run(vi.fn().mockResolvedValue(null),owner);
  expect(await absent.json()).toEqual({state:'unavailable',checkedAt:null,rows:[]});
  const invalid=await run(vi.fn().mockResolvedValue(JSON.stringify({checkedAt:'invalid',rows:[]})),owner);
  expect(invalid.status).toBe(503);
  const empty=await run(vi.fn().mockResolvedValue(JSON.stringify({checkedAt,rows:[]})),owner);
  expect(await empty.json()).toEqual({state:'checked',checkedAt,rows:[]});
  const tooMany=await run(vi.fn().mockResolvedValue(JSON.stringify({checkedAt,rows:Array(31).fill({title:'test'})})),owner);
  expect(tooMany.status).toBe(503);
 });
});
