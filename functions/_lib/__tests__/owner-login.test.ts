import {describe,it,expect} from 'vitest';
import {onRequestGet as landing} from '../../api/owner-login';
import {onRequestPost as login} from '../../api/password-login';
import {onRequestPost as register} from '../../api/password-register';
import {onRequest as consolidate} from '../../api/automation-consolidation';
import {authorize} from '../auth';

const origin='https://dashboard.test';
const token='owner-token-for-handler-test-only';
const agent='agent-token-for-handler-test-only';
const email='fictional-user@example.test';
function env(){
 const map=new Map<string,string>();
 return {TCC_ACCESS_TOKEN:token,TCC_AGENT_TOKEN:agent,TCC_LOGIN_EMAIL:email,TCC_LOGIN_PASSWORD:'fixture-word-password',
   TCC_STATE:{get:async(k:string)=>map.get(k)??null,put:async(k:string,v:string)=>{map.set(k,v);},delete:async(k:string)=>{map.delete(k);}}};
}
const get=(tail='')=>landing({request:new Request(origin+'/api/owner-login'+tail)} as never);
const post=(target:string,password:string,requestOrigin=origin)=>login({
 request:new Request(origin+'/api/password-login',{method:'POST',headers:{Origin:requestOrigin},body:new URLSearchParams({email,password,returnTo:target})}),env:env(),
} as never);
describe('human owner login entry',()=>{
 it('opens the owner human form without identity, pairing instructions or secret in HTML',async()=>{
  const r=await get('?view=background'); const html=await r.text();
  expect(r.status).toBe(200);
  expect(r.headers.get('Cache-Control')).toContain('no-store');
  expect(r.headers.get('Content-Security-Policy')).toContain("form-action 'self'");
  expect(html).toContain('タスクコントロールセンター');
  expect(html).toContain('autocomplete="username"');
  expect(html).toContain('autocomplete="current-password"');
  expect(html).toContain("if ('/#background') g('login').onsubmit");
  expect(html).toContain("localStorage.removeItem('tcc-access-token-v1')");
  expect(html).toContain('value="/api/owner-login?view=background"');
  expect(html).not.toMatch(/@example|univcorp2@|ペアリング|アクセストークン/);
 });
 it('initial setup mode is opt-in, no automatic send, and redirect stays on an allowed Dashboard view',async()=>{
  const r=await get('?view=%2F%2Fevil.invalid%2F&register=1');
  const html=await r.text();
  expect(html).toContain('value="/api/owner-login?view=overview"');
  expect(html).toContain("else if (true) showRegister(true);");
  expect(html).not.toContain('evil.invalid');
  expect(html).toContain("if (!verifiedOwner && !inviteVerified && !challenge) {\n      await sendCode();");
  const blocked=await register({request:new Request(origin+'/api/password-register',{method:'POST',headers:{Origin:origin+'-wrong','Content-Type':'application/json'},body:JSON.stringify({action:'send_code',email})}),env:env()} as never);
  expect(blocked.status).toBe(403);
 });
 it('sets secure HttpOnly session and returns to original human view, with private API still blocked without auth',async()=>{
  const r=await post('/api/owner-login?view=background','fixture-word-password');
  expect(r.status).toBe(303);
  expect(r.headers.get('Location')).toBe('/#background');
  const cookie=r.headers.get('Set-Cookie')!;
  expect(cookie).toContain('HttpOnly');expect(cookie).toContain('Secure');expect(cookie).toContain('SameSite=Lax');
  const res=await consolidate({request:new Request(origin+'/api/automation-consolidation'),env:env()} as never);
  expect(res.status).toBe(401);
  const auth=await authorize(new Request(origin+'/api/automation-consolidation',{headers:{Cookie:cookie.split(';')[0]}}),env());
  expect(auth.ok&&auth.actor).toBe('owner');
 });
 it('failed login retains page and introduces no cookie; open redirects and cross-origin submissions are rejected',async()=>{
  const miss=await post('/api/owner-login?view=background','incorrect');
  expect(miss.headers.get('Location')).toBe('/api/owner-login?view=background&login_error=invalid_credentials');
  expect(miss.headers.has('Set-Cookie')).toBe(false);
  const external=await post('https://fake.test/api/owner-login?view=background','fixture-word-password');
  expect(external.headers.get('Location')).toBe('/api/private-kanashin?mode=inventory&bank=all');
  const other=await post('/api/owner-login?view=background','fixture-word-password','https://evil.invalid');
  expect(other.headers.get('Location')).toContain('login_error=origin_required');
  expect(other.headers.has('Set-Cookie')).toBe(false);
 });
});
