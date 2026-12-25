import {describe,it,expect,vi} from 'vitest';
import {onRequest,AI_REVIEW_LINKS_KEY} from '../../api/private-ai-review-links';
const owner='fixture-owner-token-at-least-24-c',agent='fixture-agent-token-at-least-24-c';
const row={title:'架空スレッド',at:'2026-12-25T06:50:00Z',url:'https://app.slack.com/archives/C01TEST/p1234567890?thread_ts=123.45&cid=C01TEST'};
function setup(value:unknown){
 const get=vi.fn(async()=>JSON.stringify(value));const env={TCC_ACCESS_TOKEN:owner,TCC_AGENT_TOKEN:agent,TCC_STATE:{get}};
 const request=(token:string,method='GET')=>onRequest({request:new Request('https://example.test/api/private-ai-review-links',{method,headers:token?{Authorization:'Bearer '+token}:{}}),env} as never);return {get,request};
}
describe('private review links',()=>{
 it('denies anonymous, agents, and writes before reading private KV',async()=>{const {get,request}=setup({checkedAt:row.at,rows:[row]});expect((await request('')).status).toBe(401);expect((await request(agent)).status).toBe(403);expect((await request(owner,'POST')).status).toBe(405);expect(get).not.toHaveBeenCalled();});
 it('owner receives validated Slack links, not arbitrary schemes/credentials',async()=>{const {get,request}=setup({checkedAt:row.at,rows:[row]});const r=await request(owner);expect(r.headers.get('Cache-Control')).toContain('private, no-store');expect(await r.json()).toEqual({state:'available',checkedAt:row.at,rows:[row]});expect(get).toHaveBeenCalledWith(AI_REVIEW_LINKS_KEY);expect(await (await setup({checkedAt:row.at,rows:[{...row,url:row.url+'&token=fake'}]}).request(owner)).json()).toEqual({state:'unavailable'});});
});
