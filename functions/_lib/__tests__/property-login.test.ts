import {describe,it,expect,vi} from 'vitest';
import {onRequestGet} from '../../api/private-kanashin';
import {onRequestPost as connect} from '../../api/connect';
import {onRequestPost as login} from '../../api/password-login';
import {authorize} from '../auth';
const token='test-owner-token-at-least-24-characters',agent='test-agent-token-at-least-24-characters';
describe('restored property dashboard login',()=>{
 it('anonymous HTML gets login only; fragments and API remain protected',async()=>{
 const get=vi.fn(),prepare=vi.fn(),env={TCC_ACCESS_TOKEN:token,TCC_AGENT_TOKEN:agent,TCC_STATE:{get},HIRO_DATA:{prepare}};
 const run=(path:string,headers:Record<string,string>)=>onRequestGet({request:new Request('https://example.test/api/private-kanashin'+path,{headers}),env} as unknown as Parameters<typeof onRequestGet>[0]);
 const r=await run('?bank=kanashin&mode=archive',{Accept:'text/html'});
 expect(r.status).toBe(200);expect(r.headers.get('Content-Type')).toContain('text/html');
 const html=await r.text();
 expect(html).toContain('id="login" method="post" action="/api/password-login"');
 expect(html).toContain('<button type="submit">ログイン</button>');
 expect(r.headers.get('Content-Security-Policy')).toContain("form-action 'self'");
 expect(get).not.toHaveBeenCalled();expect(prepare).not.toHaveBeenCalled();
 expect((await run('?fragment=1',{Accept:'text/html'})).status).toBe(401);
 expect((await run('',{Accept:'application/json'})).status).toBe(401);
 expect((await run('',{Accept:'text/html',Authorization:'Bearer '+agent})).status).toBe(403);
 });
 it('accepts form login without JavaScript and keeps redirects on the property dashboard',async()=>{
  const kv=new Map<string,string>();
  const env={TCC_ACCESS_TOKEN:token,TCC_LOGIN_EMAIL:'fixture@example.test',TCC_LOGIN_PASSWORD:'fixture-password',
   TCC_STATE:{get:async(key:string)=>kv.get(key)??null,put:async(key:string,v:string)=>{kv.set(key,v)},delete:async(key:string)=>{kv.delete(key)}}};
  const post=(password:string,returnTo:string)=>login({request:new Request('https://example.test/api/password-login',{
   method:'POST',headers:{Origin:'https://example.test'},
   body:new URLSearchParams({email:env.TCC_LOGIN_EMAIL,password,returnTo}),
  }),env} as never);
  const destination='/api/private-kanashin?mode=ranked&bank=all';
  const success=await post(env.TCC_LOGIN_PASSWORD,destination);
  expect(success.status).toBe(303);
  expect(success.headers.get('Location')).toBe(destination);
  expect(success.headers.get('Set-Cookie')).toContain('Max-Age=31536000');
  const rejected=await post('wrong','https://evil.test');
  expect(rejected.status).toBe(303);
  expect(rejected.headers.get('Location')).toBe('/api/private-kanashin?mode=inventory&bank=all&login_error=invalid_credentials');
  expect(rejected.headers.has('Set-Cookie')).toBe(false);
 });
 it('validated owner login sets persistent secure cookie usable by original auth, rejects invalid origin or agent',async()=>{
 const env={TCC_ACCESS_TOKEN:token,TCC_AGENT_TOKEN:agent};
 const run=(key:string,origin='https://example.test')=>connect({request:new Request('https://example.test/api/connect',{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+key}}),env} as unknown as Parameters<typeof connect>[0]);
 expect((await run(agent)).status).toBe(403);expect((await run(token,'https://evil.test')).status).toBe(403);
 const r=await run(token);expect(r.status).toBe(200);const c=r.headers.get('Set-Cookie')!;expect(c).toContain('Max-Age=34560000');expect(c).toContain('HttpOnly');expect(c).toContain('Secure');expect(c).toContain('SameSite=Lax');
 expect((await authorize(new Request('https://example.test/api/private-kanashin',{headers:{Cookie:c.split(';')[0]}}),env)).ok).toBe(true);
 });
});
