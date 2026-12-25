import {describe,it,expect,vi} from 'vitest';
import {onRequestGet} from '../../api/state/index';
import {passwordLogin} from '../password-owner';
import {emptyState,STATE_KEY,JOBS_PREFIX} from '../state';
const owner='test-only-owner-key-at-least-24-characters', agent='test-only-agent-key-at-least-24-characters';
const email='owner@example.test', password='test-only-owner-password';
function setup(){
 const map=new Map<string,string>();
 const jobs={source:'pc-bg-tasks',label:'test source',observedAt:new Date().toISOString(),updatedAt:new Date().toISOString(),actor:'test',items:[{id:'sandbox-job',name:'架空の非公開タスク',platform:'windows',status:'running',enabled:true}]};
 map.set(STATE_KEY,JSON.stringify({...emptyState(),events:[{at:new Date().toISOString(),actor:'fixture',kind:'info',message:'架空の私的会話'}]}));
 map.set(JOBS_PREFIX+jobs.source,JSON.stringify(jobs));
 const TCC_STATE={get:vi.fn(async(k:string)=>map.get(k)??null),put:vi.fn(async(k:string,v:string)=>{map.set(k,v);}),delete:vi.fn(async(k:string)=>{map.delete(k);}),list:vi.fn(async()=>({keys:[]}))};
 const env={TCC_STATE,TCC_ACCESS_TOKEN:owner,TCC_AGENT_TOKEN:agent,TCC_LOGIN_EMAIL:email,TCC_LOGIN_PASSWORD:password};
 const req=(headers:HeadersInit={})=>onRequestGet({request:new Request('https://tcc.example.test/api/state',{headers}),env} as never);
 return {env,req};
}
describe('control state owner password session',()=>{
 it('authenticates a real session cookie issued by the existing password login',async()=>{
  const {env,req}=setup();
  const login=await passwordLogin(new Request('https://tcc.example.test/api/password-login',{method:'POST',headers:{Origin:'https://tcc.example.test','Content-Type':'application/json'},body:JSON.stringify({email,password})}),env as never);
  expect(login.status).toBe(200);
  const cookie=login.headers.get('Set-Cookie')!.split(';')[0];
  expect(cookie.startsWith('__Host-tcc_password=')).toBe(true);
  const response=await req({Cookie:cookie});const data=await response.json();
  expect(response.status).toBe(200);expect(data.authenticated).toBe(true);
  expect(data.jobs[0].items[0].name).toBe('架空の非公開タスク');
  expect(data.events[0].message).toBe('架空の私的会話');
 });
 it('does not disclose private jobs, events, or actor notes to anonymous or forged cookie requests',async()=>{
  const {req}=setup();
  for(const headers of [{},{Cookie:'__Host-tcc_password=forged'}]){
   const r=await req(headers as HeadersInit);const data=await r.json();
   expect(r.status).toBe(200);expect(data.authenticated).toBe(false);
   expect(data.jobs).toEqual([]);expect(data.events).toEqual([]);
  }
  expect((await req({Authorization:'Bearer not-valid'})).status).toBe(403);
  expect((await (await req({Authorization:'Bearer '+owner})).json()).authenticated).toBe(true);
 });
});
