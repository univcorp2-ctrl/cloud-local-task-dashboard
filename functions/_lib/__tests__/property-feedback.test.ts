import {describe,it,expect,vi} from 'vitest';
import {onRequestGet,onRequestPost} from '../../api/property-feedback';
import {propertyFeedbackForm,propertyFeedbackScript} from '../property-feedback-render';

const token='a'.repeat(32);
const origin='https://dash.example';
const id='de305d54-75b4-431b-adb2-eb6b9e546014';
const body={requestId:id,scope:'list',filters:'area=神奈川県&maxPrice=1000&genre=戸建',kind:'instruction',agent:'muse',body:'接道と徒歩を確認'};
function mock(){
 const rows=new Map<string,Record<string,string>>();
 const prepare=vi.fn((sql:string)=>({bind:(...a:string[])=>({
  run:async()=>{const [request_id,scope,target_key,target_json,kind,agent,body,status]=a; if(rows.has(request_id))return {success:true,meta:{changes:0}};rows.set(request_id,{request_id,scope,target_key,target_json,kind,agent,body,status,created_at:'2026-12-08T05:00:00Z',updated_at:'2026-12-08T05:00:00Z'});return {success:true,meta:{changes:1}};},
  first:async()=>rows.get(a[0])??null,
  all:async()=>({success:true,results:[...rows.values()].filter(r=>r.scope===a[0]&&r.target_key===a[1])})})}));
 return {env:{TCC_ACCESS_TOKEN:token,TCC_AGENT_TOKEN:'b'.repeat(32),HIRO_DATA:{prepare}},rows,prepare};
}
function post(env:unknown,data:unknown,headers:Record<string,string>={}){
 const req=new Request(origin+'/api/property-feedback',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:origin,...headers},body:JSON.stringify(data)});
 return onRequestPost({request:req,env} as never);
}
function get(env:unknown,query:Record<string,string>){
 return onRequestGet({request:new Request(origin+'/api/property-feedback?'+new URLSearchParams(query),{headers:{Authorization:'Bearer '+token}}),env} as never);
}
describe('owner property feedback',()=>{
 it('blocks unauthorized agent and cross-origin writes before storage',async()=>{
  const {env,prepare}=mock();
  expect((await post(env,body,{Authorization:'Bearer '+'b'.repeat(32)})).status).toBe(403);
  expect((await post(env,body,{Origin:'https://other.example'})).status).toBe(403);
  expect(prepare).not.toHaveBeenCalled();
 });
 it('persists with an idempotent retry, reads back under normalized filters, and never claims dispatch',async()=>{
  const {env,rows}=mock();
  expect((await post(env,body)).status).toBe(201);
  expect((await post(env,{...body,filters:'genre=戸建&maxPrice=1000&area=神奈川県&page=7'})).status).toBe(200);
  expect((await post(env,{...body,body:'別指示'})).status).toBe(409);
  const result=await get(env,{scope:'list',filters:body.filters});
  expect(await result.json()).toMatchObject({items:[{agent:'muse',status:'queued',body:body.body}]});
  expect(rows.size).toBe(1);
 });
 it('keeps comment separate, rejects invalid input and prevents a mismatched archive identity',async()=>{
  const {env,rows}=mock();
  expect((await post(env,{...body,agent:'shell'})).status).toBe(400);
  expect((await post(env,{...body,body:'x'.repeat(2001)})).status).toBe(400);
  expect((await post(env,{...body,scope:'property',key:'x',id:'y',source:'archive'})).status).toBe(409);
  const r=await post(env,{...body,kind:'comment'});
  expect(await r.json()).toMatchObject({item:{agent:'none',status:'saved'}});
  expect(rows.size).toBe(1);
 });
 it('renders small collapsible scoped inputs and uses text nodes for saved content',()=>{
  expect(propertyFeedbackForm('list')).toContain('この検索条件へのコメント・AI指示');
  expect(propertyFeedbackForm('property')).toContain('data-property-feedback="property"');
  expect(propertyFeedbackScript).toContain('li.textContent=');
  expect(propertyFeedbackScript).not.toContain('innerHTML');
  expect(()=>new Function(propertyFeedbackScript)).not.toThrow();
 });
});
