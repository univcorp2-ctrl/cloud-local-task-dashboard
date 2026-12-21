import {describe,it,expect,vi} from 'vitest';
import {onRequest,AUTOMATION_CONSOLIDATION_KEY} from '../../api/automation-consolidation';
const owner='local-owner-fake-at-least-24-characters';
const agent='local-agent-fake-at-least-24-characters';
const checkedAt='2026-01-01T00:15:00Z';
const fixture={checkedAt,rows:[
 {id:'keep',title:'架空の継続',state:'kept',summary:'継続の証跡テスト',evidenceUrl:'https://chatgpt.com/scheduled/automation/test'},
 {id:'pause',title:'架空の停止',state:'paused',replacement:'架空の集約先',summary:'停止確認読戻し',evidenceUrl:'https://app.notion.com/p/test'},
 {id:'pending',title:'架空の保留',state:'pending',evidenceUrl:'https://example.org/private'},
]};
function setup(raw:string|null){
 const get=vi.fn(async()=>raw);
 const env={TCC_ACCESS_TOKEN:owner,TCC_AGENT_TOKEN:agent,TCC_STATE:{get}};
 const request=(bearer='',method='GET')=>onRequest({request:new Request('https://example.org/api/automation-consolidation',{method,headers:bearer?{Authorization:'Bearer '+bearer}:{}}),env} as never);
 return {request,get};
}
describe('private automation consolidation',()=>{
 it('denies anonymous and agent tokens before touching storage; cannot modify',async()=>{
  const {request,get}=setup(JSON.stringify(fixture));
  expect((await request()).status).toBe(401);
  expect((await request(agent)).status).toBe(403);
  expect((await request(owner,'POST')).status).toBe(405);
  expect(get).not.toHaveBeenCalled();
 });
 it('returns missing snapshot with no numerical claims',async()=>{
  const {request}=setup(null);const r=await request(owner);
  expect(r.headers.get('Cache-Control')).toContain('no-store');
  expect(await r.json()).toEqual({state:'unavailable',checkedAt:null,counts:null,rows:[]});
 });
 it('derives checked counts and strips unapproved evidence URLs',async()=>{
  const {request,get}=setup(JSON.stringify(fixture));const r=await request(owner);const body=await r.json();
  expect(get).toHaveBeenCalledWith(AUTOMATION_CONSOLIDATION_KEY);
  expect(body.counts).toEqual({verified:2,kept:1,paused:1,pending:1});
  expect(body.rows[2].evidenceUrl).toBe('');
  expect(body.rows[1].replacement).toBe('架空の集約先');
 });
 it('rejects duplicate rows and any verified rows without allowable evidence',async()=>{
  for(const rows of [
   [fixture.rows[0],fixture.rows[0]],
   [{...fixture.rows[1],evidenceUrl:'https://github.com/a?token=not-safe'}],
   [{...fixture.rows[1],summary:''}],
  ])expect((await setup(JSON.stringify({checkedAt,rows})).request(owner)).status).toBe(503);
 });
});
