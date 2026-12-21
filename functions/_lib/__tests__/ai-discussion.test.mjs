// @vitest-environment node
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, it, expect } from 'vitest';
import { onRequest as owner } from '../../api/ai-discussion/index';
import { onRequest as agent } from '../../api/ai-discussion/agent';
const origin = 'https://dashboard.example';
const token = 'local-owner-test-only-not-a-secret';
const privateEnv = { TCC_ACCESS_TOKEN: token, TCC_AGENT_TOKEN: 'local-base-agent-test-not-secret' };
function db() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('../../../migrations/hiro-data/20261217_ai_discussion.sql', import.meta.url),'utf8'));
  function prepare(query) {
    function stmt(values) {
      const q = sql.prepare(query);
      return { bind: (...args) => stmt(args), async first(){return q.get(...values) ?? null;}, async all(){return {results:q.all(...values)};}, async run(){return {meta:{changes:Number(q.run(...values).changes)}};} };
    }
    return stmt([]);
  }
  return { prepare, async batch(items) {sql.exec('BEGIN');try{const out=[];for(const s of items)out.push(await s.run());sql.exec('COMMIT');return out;}catch(e){sql.exec('ROLLBACK');throw e;}} };
}
const req = (path, key, payload, from = origin) => new Request(origin + path, {
  method:payload ? 'POST':'GET', headers:{...(key && { Authorization:'Bearer '+key }), ...(payload && { 'Content-Type':'application/json', Origin:from })},
  body:payload && JSON.stringify(payload),
});
const ownerPath='/api/ai-discussion';
const agentPath=ownerPath+'/agent';
function setup() {
  const env = { ...privateEnv, HIRO_DATA: db() };
  const o = (body, key=token, from=origin) => owner({env,request:req(ownerPath,key,body,from)});
  const a = (key, body) => agent({env,request:req(agentPath,key,body)});
  const pair = async id => (await (await o({action:'pair',agent:id})).json()).token;
  const create = async (participants, rounds=1) => {
    const id=crypto.randomUUID();
    const response=await o({action:'start',id,taskId:crypto.randomUUID(),title:'SAMPLE TASK',brief:'Fictional comparison',participants,rounds,reviewed:true});
    expect(response.status).toBe(201);
    return id;
  };
  return {o,a,pair,create};
}
describe('task-bound AI discussion', () => {
  it('rejects anonymous/public state credentials, foreign origins, and owner tokens at the agent endpoint', async () => {
    const {o,a} = setup();
    expect((await o(undefined,'')).status).toBe(401);
    expect((await o(undefined,privateEnv.TCC_AGENT_TOKEN)).status).toBe(403);
    expect((await o({action:'pair',agent:'dot'},token,'https://foreign.example')).status).toBe(403);
    expect((await a(token,{action:'poll'})).status).toBe(401);
    expect((await o({action:'pair',agent:'made-up'})).status).toBe(400);
  });
  it('preserves separate Grok and Gemini identities in a 14-turn plan', async () => {
    const {o,a,pair,create}=setup();
    const order=['muse','antigravity','claude-duet','ollama','grok','gemini','dot'];
    const keys={};
    for (const name of order) keys[name]=await pair(name);
    expect(keys.grok).not.toEqual(keys.gemini);
    const id=await create(order,2);
    for (let position=0;position<14;position++) {
      const current=order[position%order.length];
      const {agent:identity,job}=await (await a(keys[current],{action:'poll',expectedAgent:current})).json();
      expect(identity).toBe(current);
      expect(job.position).toBe(position);
      if (current==='gemini') expect(job.previous[position-1]).toMatchObject({agent:'grok'});
      const reply={action:'reply',id,position,claim:job.claim,reply:'synthetic endpoint test '+position,evidenceId:'fixture-'+position};
      const wrong=current==='grok'?'gemini':'grok';
      expect((await a(keys[wrong],reply)).status).toBe(409);
      expect((await a(keys[current],reply)).status).toBe(200);
    }
    const view=await (await o()).json();
    expect(view.discussions[0].turns.map(t=>t.agent)).toEqual([...order,...order]);
    for (const name of ['grok','gemini']) expect(view.agents.find(a=>a.id===name)).toMatchObject({configured:true,lastReply:expect.any(String)});
  });
  it('registers an independent Ollama device and records its real API path in a 10-turn plan', async () => {
    const {o,a,pair,create}=setup();
    const order=['muse','antigravity','claude-duet','ollama','dot'];
    const keys={};
    const localTestKey='ad_'+'b'.repeat(64);
    const hashBuffer=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(localTestKey));
    const fingerprint=Buffer.from(hashBuffer).toString('hex');
    expect((await o({action:'register-device',agent:'ollama',fingerprint},privateEnv.TCC_AGENT_TOKEN)).status).toBe(403);
    expect((await o({action:'register-device',agent:'ollama',fingerprint})).status).toBe(201);
    for (const name of order) keys[name]=name==='ollama'?localTestKey:await pair(name);
    const id=await create(order,2);
    expect((await a(keys.muse,{action:'poll',expectedAgent:'ollama'})).status).toBe(403);
    expect((await (await a(keys.ollama,{action:'poll'})).json()).job).toBeNull();
    for (let p=0;p<10;p++) {
      const name=order[p%5];
      const {agent:who,job}=await (await a(keys[name],{action:'poll',expectedAgent:name})).json();
      expect(who).toBe(name);
      expect(job).toMatchObject({discussion_id:id,position:p});
      if (p===4) expect(job.previous[3]).toMatchObject({agent:'ollama',reply:'synthetic answer 3'});
      const body={action:'reply',id,position:p,claim:job.claim,reply:'synthetic answer '+p,evidenceId:'ollama-path-test-'+p};
      expect((await a(keys[order[(p+1)%5]],body)).status).toBe(409);
      expect((await a(keys[name],body)).status).toBe(200);
    }
    const view=await (await o()).json();
    expect(view.discussions[0].turns).toHaveLength(10);
    expect(view.agents.find(a=>a.id==='ollama')).toMatchObject({configured:true,lastReply:expect.any(String)});
    await o({action:'revoke',agent:'ollama'});
    expect((await a(localTestKey,{action:'poll'})).status).toBe(403);
  });
  it('exchanges two rounds through four scoped clients, records an ordered history, and handles retried replies', async () => {
    const {o,a,pair,create}=setup();
    const order=['muse','antigravity','claude-duet','dot'];
    const keys={};
    for(const name of order) keys[name]=await pair(name);
    const id=await create([...order].reverse(),2);
    expect((await (await a(keys.dot,{action:'poll'})).json()).job).toBeNull();
    for(let p=0;p<8;p++){
      const name=order[p%4];
      const k=keys[name];
      const job=(await (await a(k,{action:'poll'})).json()).job;
      expect(job).toMatchObject({discussion_id:id,position:p,previous:Array(p).fill(expect.any(Object))});
      if(p) expect(job.previous[p-1].reply).toBe('answer '+(p-1));
      expect((await (await a(k,{action:'poll'})).json()).job).toBeNull();
      const body={action:'reply',id,position:p,claim:job.claim,reply:'answer '+p,evidenceId:'synthetic-test-'+p};
      expect((await a(keys[order[(p+1)%4]],body)).status).toBe(409);
      expect((await a(k,body)).status).toBe(200);
      expect((await a(k,body)).status).toBe(200);
    }
    const {agents,discussions}=await (await o()).json();
    expect(agents.filter(i=>i.configured).map(i=>i.id)).toEqual(order);
    expect(agents.filter(i=>i.configured).every(i=>i.lastSeen&&i.lastReply)).toBe(true);
    expect(agents.find(i=>i.id==='ollama')).toEqual({id:'ollama',configured:false,lastSeen:null,lastReply:null});
    expect(discussions[0].turns.map(t=>t.reply)).toEqual(Array.from({length:8},(_,p)=>'answer '+p));
    expect(discussions[0].turns[0]).not.toHaveProperty('claim');
  });
  it('enrolls a local device by SHA-256 only', async () => {
    const {o,a}=setup();
    const k='ad_'+'ab'.repeat(32);
    const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(k))).toString('hex');
    const response=await o({action:'register-device',agent:'antigravity',fingerprint:hash});
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ok:true,agent:'antigravity'});
    expect((await a(k,{action:'poll'})).status).toBe(200);
    expect((await a('ad_'+hash,{action:'poll'})).status).toBe(403);
  });
  it('revokes replaced credentials and stops new replies after cancellation',async()=>{
    const {o,a,pair,create}=setup();
    const old=await pair('muse');
    const fresh=await pair('muse');
    expect((await a(old,{action:'poll'})).status).toBe(403);
    const id=await create(['muse','dot']);
    const job=(await (await a(fresh,{action:'poll'})).json()).job;
    expect((await o({action:'stop',id})).status).toBe(200);
    expect((await a(fresh,{action:'reply',id,position:0,claim:job.claim,reply:'late',evidenceId:'test'})).status).toBe(409);
  });
});
