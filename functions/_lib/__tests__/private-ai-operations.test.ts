import {describe,it,expect,vi} from 'vitest';
import {onRequest,AI_OPERATIONS_LINK_KEY} from '../../api/private-ai-operations';
const owner='test-only-owner-token-minimum-24';
const agent='test-only-agent-token-minimum-24';
const fixture='https://test-operations.example.chatgpt.site/dispatch/';
function setup(raw:string|null) {
 const get=vi.fn(async()=>raw);
 const env={TCC_ACCESS_TOKEN:owner,TCC_AGENT_TOKEN:agent,TCC_STATE:{get}};
 const req=(token='',method='GET')=>onRequest({request:new Request('https://example.test/api/private-ai-operations',{method,headers:token?{Authorization:'Bearer '+token}:{}}),env} as never);
 return {req,get};
}
describe('private AI operations entry',()=>{
 it('anonymous/agent/write requests never read private storage',async()=>{
  const {req,get}=setup(fixture);
  expect((await req()).status).toBe(401);
  expect((await req(agent)).status).toBe(403);
  expect((await req(owner,'POST')).status).toBe(405);
  expect(get).not.toHaveBeenCalled();
 });
 it('returns the existing owner link only, with private cache headers',async()=>{
  const {req,get}=setup(fixture);const response=await req(owner);
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toContain('private, no-store');
  expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
  expect(await response.json()).toEqual({state:'available',url:fixture});
  expect(get).toHaveBeenCalledWith(AI_OPERATIONS_LINK_KEY);
 });
 it('fails closed on missing, malformed, unsafe or token-containing paths',async()=>{
  for(const raw of [null,'http://test-operations.example.chatgpt.site/dispatch/',fixture+'?key=secret',fixture+'#secret','https://example.org/dispatch/','https://user:pass@test-operations.example.chatgpt.site/dispatch/'])
   expect(await (await setup(raw).req(owner)).json()).toEqual({state:'unavailable'});
 });
});
