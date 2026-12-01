import {describe,it,expect,vi} from 'vitest';
import {contactProgress,onRequestGet} from '../../api/property-evidence';
const owner='fixture-owner-token-at-least-24-characters';
const listing='https://www.rakumachi.jp/syuuekibukken/kanto/kanagawa/dim1004/1234567/show.html';
describe('property contact progress',()=>{
 it('empty history is not unsent and no invented follow-up date',()=>{
  const p=contactProgress([]);
  expect(p.status).toContain('未送信とは断定しない');
  expect(p.nextFollow).toBe('');
  expect(p.nextCheck).toContain('未確認');
  expect(p.resend).toContain('再請求しない');
 });
 it('uses recorded follow-up instead of guessing a date',()=>{
  expect(contactProgress([{next_follow:'2026-11-30 12:07'}],'返信確認').nextFollow).toBe('2026-11-30 12:07');
  expect(contactProgress([],'返信確認').nextAction).toBe('返信確認');
 });
 it('uses the exact ranked listing, suppresses receipt-only links and returns verified direct correspondence and follow-up',async()=>{
  const event={source:'gmail',channel:'form',direction:'in',result:'receipt',evidence_kind:'gmail_receipt',message_id:'1234567890abcdef',thread_ref:'https://www.rakumachi.jp/message/7654321',next_follow:'2026-11-30',event_at:'2026-11-26'};
  const verified={...event,channel:'media',result:'replied',evidence_kind:'media_message_read'};
  const calls:unknown[][]=[];
  const db={prepare:vi.fn((sql:string)=>({bind:(...args:unknown[])=>({all:async()=>{
   calls.push(args);
   if(sql.includes('v_rank_active'))return {success:true,results:[{canonical_id:'canon',raw_json:JSON.stringify({links:[{url:listing}]})}]};
   if(sql.includes('v_property_identity'))return {success:true,results:[]};
   if(sql.includes('FROM send_log'))return {success:true,results:[event,verified]};
   throw Error('unexpected sql');
  }})}))};
  const request=new Request('https://example.test/api/property-evidence?source=ranking&id=ranked&key=canon',{headers:{Authorization:'Bearer '+owner}});
  const r=await onRequestGet({request,env:{TCC_ACCESS_TOKEN:owner,HIRO_DATA:db}} as never);
  expect(r.status).toBe(200);const d=await r.json() as any;
  expect(calls.some(a=>a.includes(listing))).toBe(true);
  expect(d.events[0].directLink).toBe('');
  expect(d.events[1].directLink).toBe(verified.thread_ref);
  expect(d.events[0].direction).toBe('in');
  expect(d.progress.nextFollow).toBe('2026-11-30');
 });
});