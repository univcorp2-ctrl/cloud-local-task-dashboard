import {describe,it,expect,vi} from 'vitest';
import {onRequestGet} from '../../api/private-kanashin';
import {onRequestPost as connect} from '../../api/connect';
import {authorize} from '../auth';
const token='test-owner-token-at-least-24-characters',agent='test-agent-token-at-least-24-characters';
describe('restored property dashboard login',()=>{
 it('anonymous HTML gets login only; fragments and API remain protected',async()=>{
 const get=vi.fn(),prepare=vi.fn(),env={TCC_ACCESS_TOKEN:token,TCC_AGENT_TOKEN:agent,TCC_STATE:{get},HIRO_DATA:{prepare}};
 const run=(path:string,headers:Record<string,string>)=>onRequestGet({request:new Request('https://example.test/api/private-kanashin'+path,{headers}),env} as unknown as Parameters<typeof onRequestGet>[0]);
 const r=await run('?bank=kanashin&mode=archive',{Accept:'text/html'});
 expect(r.status).toBe(401);expect(r.headers.get('Content-Type')).toContain('text/html');expect(await r.text()).toContain('id="login"');expect(get).not.toHaveBeenCalled();expect(prepare).not.toHaveBeenCalled();
 expect((await run('?fragment=1',{Accept:'text/html'})).status).toBe(401);
 expect((await run('',{Accept:'application/json'})).status).toBe(401);
 expect((await run('',{Accept:'text/html',Authorization:'Bearer '+agent})).status).toBe(403);
 });
 it('validated owner login sets persistent secure cookie usable by original auth, rejects invalid origin or agent',async()=>{
 const env={TCC_ACCESS_TOKEN:token,TCC_AGENT_TOKEN:agent};
 const run=(key:string,origin='https://example.test')=>connect({request:new Request('https://example.test/api/connect',{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+key}}),env} as unknown as Parameters<typeof connect>[0]);
 expect((await run(agent)).status).toBe(403);expect((await run(token,'https://evil.test')).status).toBe(403);
 const r=await run(token);expect(r.status).toBe(200);const c=r.headers.get('Set-Cookie')!;expect(c).toContain('Max-Age=34560000');expect(c).toContain('HttpOnly');expect(c).toContain('Secure');expect(c).toContain('SameSite=Lax');
 expect((await authorize(new Request('https://example.test/api/private-kanashin',{headers:{Cookie:c.split(';')[0]}}),env)).ok).toBe(true);
 });
});