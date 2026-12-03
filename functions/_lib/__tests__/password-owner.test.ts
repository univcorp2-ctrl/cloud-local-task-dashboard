// @vitest-environment node
import {describe,it,expect,vi} from 'vitest';
import {decodeJwt} from 'jose';
import {passwordLogin,passwordConfigured,passwordSessionValid,passwordConfigurationIssues} from '../password-owner';
import {authorize} from '../auth';
import {propertyLoginPage} from '../property-login';
const origin='https://cloud-local-task-dashboard.pages.dev';
const fixture=()=>{const m=new Map<string,string>();return {TCC_ACCESS_TOKEN:'fixture-owner-00000000000000000000',TCC_AGENT_TOKEN:'fixture-agent-00000000000000000000',GOOGLE_OWNER_EMAIL:'fixture-owner@example.com',TCC_LOGIN_PASSWORD:'fixture-password-0123456789',TCC_STATE:{get:async(k:string)=>m.get(k)||null,put:async(k:string,v:string)=>{m.set(k,v)},delete:async(k:string)=>{m.delete(k)}} as unknown as KVNamespace}};
const request=(email:string,password:string,from=origin)=>new Request(origin+'/api/password-login',{method:'POST',headers:{Origin:from,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1'},body:JSON.stringify({email,password})});
describe('email/password owner login',()=>{
 it('uses D1 for consecutive login attempts even when KV writes fail',async()=>{
  const e=fixture();
  const put=vi.fn(async()=>{throw new Error('KV PUT failed: 429')});
  const run=vi.fn(async()=>({success:true,meta:{changes:1}}));
  const db={prepare:()=>({bind:()=>({first:async()=>({attempts:1}),run})})} as unknown as D1Database;
  const env={...e,HIRO_DATA:db,TCC_STATE:{...e.TCC_STATE,put}};
  const login=()=>passwordLogin(request(e.GOOGLE_OWNER_EMAIL,e.TCC_LOGIN_PASSWORD),env);
  expect((await login()).status).toBe(200);
  expect((await login()).status).toBe(200);
  expect(put).not.toHaveBeenCalled();
 });
 it('disabled until configured; rejects wrong email, password and origin',async()=>{
  const e=fixture();expect(passwordConfigured({...e,TCC_LOGIN_PASSWORD:undefined})).toBe(false);
  expect((await passwordLogin(request(e.GOOGLE_OWNER_EMAIL,e.TCC_LOGIN_PASSWORD),{...e,TCC_LOGIN_PASSWORD:undefined})).status).toBe(503);
  expect((await passwordLogin(request(e.GOOGLE_OWNER_EMAIL,e.TCC_LOGIN_PASSWORD,'https://evil.example'),e)).status).toBe(403);
  expect((await passwordLogin(request('other@example.com',e.TCC_LOGIN_PASSWORD),e)).status).toBe(403);
  expect((await passwordLogin(request(e.GOOGLE_OWNER_EMAIL,'wrong'),e)).status).toBe(403);
  expect(await propertyLoginPage({requestUrl:new URL(origin+'/api/private-kanashin?login_error=password_not_configured')}).text()).toContain('初回パスワード設定');
 });
 it('reports only non-secret readiness reason codes',()=>{
  const e=fixture();
  expect(passwordConfigurationIssues(e)).toEqual([]);
  expect(passwordConfigurationIssues({...e,TCC_LOGIN_EMAIL:'not-an-email',TCC_LOGIN_PASSWORD:'',TCC_ACCESS_TOKEN:'',TCC_STATE:undefined})).toEqual(['owner_email_invalid_or_missing','password_empty_or_missing','owner_signing_key_invalid_or_missing','session_storage_missing']);
 });
 it('accepts an administrator-configured password shorter than 16 characters without disabling exact authentication',async()=>{
  const e={...fixture(),TCC_LOGIN_PASSWORD:'test-only'};
  expect(passwordConfigured(e)).toBe(true);
  expect(passwordConfigured({...e,TCC_LOGIN_PASSWORD:''})).toBe(false);
  expect(passwordConfigured({...e,TCC_LOGIN_PASSWORD:'   '})).toBe(false);
  expect((await passwordLogin(request(e.GOOGLE_OWNER_EMAIL,'wrong'),e)).status).toBe(403);
  expect((await passwordLogin(request('other@example.com',e.TCC_LOGIN_PASSWORD),e)).status).toBe(403);
  const r=await passwordLogin(request(e.GOOGLE_OWNER_EMAIL,e.TCC_LOGIN_PASSWORD),e);
  expect(r.status).toBe(200);
  expect(await authorize(new Request(origin+'/api/private-kanashin',{headers:{Cookie:r.headers.get('Set-Cookie')!.split(';')[0]}}),e)).toEqual({ok:true,actor:'owner',via:'password'});
  expect(await authorize(new Request(origin+'/api/private-kanashin'),e)).toMatchObject({ok:false,status:401});
 });
 it('signed persistent cookie authorizes owner only, never exposes password or owner token, revoked on rotation',async()=>{
  const e=fixture();const r=await passwordLogin(request(e.GOOGLE_OWNER_EMAIL,e.TCC_LOGIN_PASSWORD),e);expect(r.status).toBe(200);
  const c=r.headers.get('Set-Cookie')!;expect(c).toContain('Max-Age=31536000');expect(c).toContain('HttpOnly');expect(c).toContain('Secure');expect(c).toContain('SameSite=Lax');expect(c).not.toContain(e.TCC_ACCESS_TOKEN);expect(c).not.toContain(e.TCC_LOGIN_PASSWORD);
  const claims=decodeJwt(c.split(';')[0].split('=')[1]);
  expect(claims.exp!-claims.iat!).toBe(365*86400);
  const req=new Request(origin+'/api/private-kanashin',{headers:{Cookie:c.split(';')[0]}});
  expect(await authorize(req,e)).toEqual({ok:true,actor:'owner',via:'password'});
  expect(await passwordSessionValid(req,{...e,TCC_LOGIN_PASSWORD:'changed-password-12345'})).toBe(false);
  expect(await passwordSessionValid(new Request(req.url,{headers:{Cookie:c.split(';')[0]+'x'}}),e)).toBe(false);
  expect(await authorize(new Request(req.url,{headers:{Cookie:c.split(';')[0],Authorization:'Bearer '+e.TCC_AGENT_TOKEN}}),e)).toEqual({ok:true,actor:'agent',via:'bearer'});
 });
 it('throttles repeated failures',async()=>{const e=fixture();for(let i=0;i<10;i++)expect((await passwordLogin(request(e.GOOGLE_OWNER_EMAIL,'wrong'),e)).status).toBe(403);expect((await passwordLogin(request(e.GOOGLE_OWNER_EMAIL,e.TCC_LOGIN_PASSWORD),e)).status).toBe(429)});
});
