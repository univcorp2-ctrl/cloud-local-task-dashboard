import {describe,it,expect,vi} from 'vitest';
import {onRequest,CRM_SNAPSHOT_KEY,parseCrm} from '../../api/crm';
const owner='fixture-owner-token-at-least-24-characters';
const agent='fixture-agent-token-at-least-24-characters';
const check='2026-01-02T12:00:00Z';
const base={id:'fixture-1',view:'buy_replies',title:'架空の送付先',party:'架空の相手',status:'返信受領',summary:'架空の要約',evidenceUrl:'https://mail.google.com/mail/u/0/?authuser=fixture%40example.test#all/fixture',observedAt:'2026-01-02T11:30:00Z'};
const cover=[{view:'buy_replies',state:'verified',detail:'架空の原本範囲'},{view:'matches_unsent',state:'partial',detail:'架空の照合範囲'},{view:'followups_due',state:'unavailable',detail:'架空の未確認'}];
const data={checkedAt:check,coverage:cover,rows:[base]};
function setup(raw:string|null){
 const get=vi.fn(async()=>raw);
 const env={TCC_ACCESS_TOKEN:owner,TCC_AGENT_TOKEN:agent,TCC_STATE:{get}};
 const request=(token='',method='GET')=>onRequest({request:new Request('https://board.test/api/crm',{method,headers:token?{Authorization:'Bearer '+token}:{}}),env} as never);
 return {request,get};
}
describe('owner-only CRM',()=>{
 it('denies every anonymous/agent request and writes before reading private storage',async()=>{
  const {request,get}=setup(JSON.stringify(data));
  expect((await request()).status).toBe(401);
  expect((await request(agent)).status).toBe(403);
  expect((await request(owner,'PUT')).status).toBe(405);
  expect(get).not.toHaveBeenCalled();
 });
 it('uses a single key and no-store; absent snapshots do not fabricate coverage or counts',async()=>{
  const {request,get}=setup(null);const r=await request(owner);
  expect(r.headers.get('Cache-Control')).toContain('no-store');
  expect(await r.json()).toEqual({state:'unavailable',checkedAt:null,coverage:[],rows:[]});
  expect(get).toHaveBeenCalledExactlyOnceWith(CRM_SNAPSHOT_KEY);
 });
 it('projects only explicit fields, supports original Gmail hash and keeps coverage',async()=>{
  const {request}=setup(JSON.stringify({...data,rows:[{...base,rawBody:'not permitted',html:'<div>fake</div>'}]}));
  const response=await request(owner);
  expect(response.status).toBe(200);
  const body=await response.json();expect(body.rows).toEqual([base]);expect(body.coverage).toEqual(cover);
 });
 it('fails on duplicate IDs, unknown sources, secret query, invalid time or missing coverage',()=>{
  for(const x of [
    {...data,rows:[base,base]},
    {...data,rows:[{...base,evidenceUrl:'https://fake.test/evidence'}]},
    {...data,rows:[{...base,evidenceUrl:'https://github.com/example?token=not-a-real-key'}]},
    {...data,rows:[{...base,observedAt:'2026-01-03T12:00:00Z'}]},
    {...data,coverage:cover.slice(0,2)},
  ])expect(()=>parseCrm(JSON.stringify(x))).toThrow();
 });
 it('excludes followups without known elapsed deadline or in unavailable coverage',()=>{
  const dueCover=[...cover.slice(0,2),{...cover[2],state:'partial'}];
  const item={...base,view:'followups_due'};
  expect(()=>parseCrm(JSON.stringify({...data,rows:[{...item,dueAt:check}]}))).toThrow();
  expect(()=>parseCrm(JSON.stringify({...data,coverage:dueCover,rows:[item]}))).toThrow();
  expect(()=>parseCrm(JSON.stringify({...data,coverage:dueCover,rows:[{...item,dueAt:'2026-01-02T13:00:00Z'}]}))).toThrow();
  expect(parseCrm(JSON.stringify({...data,coverage:dueCover,rows:[{...item,dueAt:check}]})).rows).toHaveLength(1);
 });
});

describe('CRM confirmed contacts projection',()=>{
 const row={id:'contact-1',title:'架空の関係者',status:'返信確認済み',summary:'返信を原本で確認',evidenceUrl:'https://mail.google.com/mail/u/0/#all/fixture',observedAt:base.observedAt};
 const contacts={coverage:{state:'partial',detail:'架空の照合範囲',candidateCount:154},rows:[row]};
 it('keeps legacy snapshots compatible and candidate counts separate from confirmed owner-only rows',async()=>{
  expect(parseCrm(JSON.stringify(data)).contacts).toBeUndefined();
  const {request,get}=setup(JSON.stringify({...data,contacts:{...contacts,rows:[{...row,body:'not exposed',email:'fixture@example.test'}]}}));
  expect((await request(agent)).status).toBe(403);
  expect(get).not.toHaveBeenCalled();
  const response=await request(owner);
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  expect((await response.json()).contacts).toEqual(contacts);
 });
 it('rejects duplicate contacts and raw addresses or unverified contact rows',()=>{
  for(const bad of [{...contacts,rows:[row,row]},{...contacts,rows:[{...row,title:'fixture@example.test'}]},
    {...contacts,rows:[{...row,evidenceUrl:base.evidenceUrl}]},{...contacts,coverage:{state:'unavailable',detail:'fake'}},
    {...contacts,coverage:{state:'verified',detail:'fake',candidateCount:154}}]){
   expect(()=>parseCrm(JSON.stringify({...data,contacts:bad}))).toThrow();
  }
 });
});
