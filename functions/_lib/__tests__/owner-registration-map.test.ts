// @vitest-environment node
import {describe,it,expect} from 'vitest';
import {onRequestPost as register} from '../../api/password-register';
import {passwordLogin,passwordSessionValid} from '../password-owner';
import {authorize} from '../auth';
import {propertyLoginPage} from '../property-login';
import {renderPropertyCards,archiveRows} from '../unified-property-render';
import {searchParams} from '../unified-properties';
const origin='https://example.test';
const email='fixture@example.test',legacy='fixture-original-password',newPass='fixture-new-password';
function fixture(){
 const m=new Map<string,string>();
 const env={TCC_LOGIN_EMAIL:email,TCC_LOGIN_PASSWORD:legacy,TCC_ACCESS_TOKEN:'fixture-owner-authorization-123456789',TCC_AGENT_TOKEN:'fixture-agent-authorization-123456789',TCC_STATE:{get:async(k:string)=>m.get(k)??null,put:async(k:string,v:string)=>{m.set(k,v)},delete:async(k:string)=>{m.delete(k)}} as unknown as KVNamespace};
 return {env,m};
}
function req(path:string,data:object,token?:string,from=origin){
 return new Request(origin+path,{method:'POST',headers:{Origin:from,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(data)});
}
describe('owner verified self registration',()=>{
 it('rejects anonymous, agent, cross-origin, wrong email, and short password; does not write credentials',async()=>{
  const {env,m}=fixture();
  const run=(token?:string,mail=email,pass=newPass,from=origin)=>register({request:req('/api/password-register',{email:mail,password:pass},token,from),env} as never);
  expect((await run()).status).toBe(403);
  expect((await run(env.TCC_AGENT_TOKEN)).status).toBe(403);
  expect((await run(env.TCC_ACCESS_TOKEN,email,newPass,'https://evil.test')).status).toBe(403);
  expect((await run(env.TCC_ACCESS_TOKEN,'other@example.test')).status).toBe(403);
  expect((await run(env.TCC_ACCESS_TOKEN,email,'short')).status).toBe(400);
  expect(m.size).toBe(0);
 });
 it('registers a verified owner, stores only salt/hash, logs in independently, preserves legacy login',async()=>{
  const {env,m}=fixture();
  const result=await register({request:req('/api/password-register',{email,password:newPass},env.TCC_ACCESS_TOKEN),env} as never);
  expect(result.status).toBe(200);
  const stored=[...m.values()].join('');expect(stored).not.toContain(newPass);expect(stored).not.toContain(env.TCC_ACCESS_TOKEN);expect(stored).toMatch(/"verifier":"[a-f0-9]{64}"/);
  const login=await passwordLogin(req('/api/password-login',{email,password:newPass}),env);
  expect(login.status).toBe(200);const c=login.headers.get('Set-Cookie')!;
  expect(c).toContain('__Host-tcc_password=r.');expect(c).toContain('HttpOnly');expect(c).not.toContain(newPass);
  const privateReq=new Request(origin+'/api/private-kanashin',{headers:{Cookie:c.split(';')[0]}});
  expect(await passwordSessionValid(privateReq,env)).toBe(true);
  expect(await authorize(privateReq,env)).toEqual({ok:true,actor:'owner',via:'password'});
  expect((await passwordLogin(req('/api/password-login',{email,password:'incorrect'}),env)).status).toBe(403);
  expect((await passwordLogin(req('/api/password-login',{email,password:legacy}),env)).status).toBe(200);
  expect((await authorize(new Request(privateReq.url),env)).ok).toBe(false);
 });
 it('allows only a valid unused email invite, rejects replay and other email',async()=>{
  const {env}=fixture();const invite='a'.repeat(64);let available=true;
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(invite))),x=>x.toString(16).padStart(2,'0')).join('');
  const db={prepare:(sql:string)=>({bind:(h:string,now:number)=>({first:async()=>{if(h!==hash||!available||now<=0)return null;if(sql.includes('SELECT'))return {valid:1};if(!sql.includes('DELETE'))return null;available=false;return {token_hash:h}}})})};
  const run=(i:string,mail=email)=>register({request:req('/api/password-register',{email:mail,password:newPass,invite:i}),env:{...env,HIRO_DATA:db}} as never);
  const verify=(i:string)=>register({request:req('/api/password-register',{action:'verify',invite:i}),env:{...env,HIRO_DATA:db}} as never);
  expect((await verify('b'.repeat(64))).status).toBe(403);
  const checked=await verify(invite);expect(checked.status).toBe(200);expect(await checked.json()).toEqual({ok:true,email});
  expect(available).toBe(true);
  expect((await run(invite,'other@example.test')).status).toBe(403);
  expect((await run('b'.repeat(64))).status).toBe(403);
  expect((await run(invite)).status).toBe(200);
  expect((await run(invite)).status).toBe(403);
  expect((await verify(invite)).status).toBe(403);
  expect((await passwordLogin(req('/api/password-login',{email,password:newPass}),env)).status).toBe(200);
 });
 it('offers registration without revealing secrets or requiring a code when already verified',async()=>{
  const anon=await propertyLoginPage(true).text(),owner=await propertyLoginPage(true,true).text();
  expect(anon).toContain('id="show-register"');expect(anon).toContain('id="register" hidden');expect(anon).not.toContain('id="reg-code"');expect(anon).not.toContain('/api/pair/redeem');
  expect(owner).toContain('id="register">');expect(owner).not.toContain('id="reg-code"');
  for(const html of [anon,owner]){const js=html.match(/<script>([\s\S]+)<\/script>/)?.[1];expect(()=>new Function(js!)).not.toThrow()}
 });
});
describe('Google Maps per-property action',()=>{
 it('links the recorded address below the title and leaves unknown addresses unlinked',()=>{
  const f=searchParams(origin+'/?mode=inventory');
  const address='東京都杉並区天沼1丁目2-3';
  const html=renderPropertyCards(f,[{id:'1',source:'notion',name:'Fixture',address},{id:'2',source:'notion',name:'Unknown',address:'調査中'}]);
  expect(html.indexOf('map-button')).toBeGreaterThan(html.indexOf('</h2>'));
  const href=html.match(/class="btn map-button" href="([^"]+)"/)?.[1]!.replace(/&amp;/g,'&');
  expect(new URL(href!).hostname).toBe('www.google.com');expect(new URL(href!).searchParams.get('query')).toBe(address);
  expect(html.match(/class="btn map-button"/g)).toHaveLength(1);expect(html).toContain('Googleマップ・住所未確認');
 });
 it('uses the address in saved analysis lead',()=>{
  const f=searchParams(origin+'/?mode=archive');
  const out=archiveRows('<section data-key="fixture"><h2>東京都杉並区の戸建</h2><p class="lead">所在地：東京都杉並区天沼1丁目｜木造</p></section>',f);
  expect(out.body).toContain('Googleマップ');expect(out.body).toContain('maps/search');
 });
});
