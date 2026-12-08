import {describe,expect,it} from 'vitest';
import {directContactRef,contactState} from '../property-contact-state';

const mail=(result:string,extra:Record<string,unknown>={})=>({result,direction:'out',evidence_kind:'gmail_message_read',event_at:'2026-12-01 10:00:00',ai:'fixture-ai',thread_ref:'https://mail.google.com/mail/u/?authuser=owner%40example.test#all/1234567890abcdef',...extra});

describe('account-bound direct contact evidence',()=>{
 it('rejects numeric, absent and conflicting accounts and search URLs',()=>{
  for(const thread_ref of [
   'https://mail.google.com/mail/u/0/#all/1234567890abcdef',
   'https://mail.google.com/mail/#all/1234567890abcdef',
   'https://mail.google.com/mail/u/other@example.test/?authuser=owner@example.test#all/1234567890abcdef',
   'https://mail.google.com/mail/u/?authuser=owner@example.test#search/property',
  ])expect(directContactRef({thread_ref})).toBe('');
 });
 it('normalizes an explicitly bound thread without inventing an ID or account',()=>{
  expect(directContactRef(mail('sent'))).toBe(mail('sent').thread_ref);
  expect(directContactRef({thread_ref:'https://mail.google.com/mail/u/owner@example.test/#sent/thread-f:1311768467294899695'})).toBe(mail('sent').thread_ref);
 });
 it('keeps existing verified portal direct paths and rejects unsafe destinations',()=>{
  expect(directContactRef({thread_ref:'https://www.rakumachi.jp/message/12345'})).toBe('https://www.rakumachi.jp/message/12345');
  for(const thread_ref of ['javascript:alert(1)','https://mail.google.com.evil.test/mail/u/?authuser=a@b.test#all/1234567890abcdef','https://user:pass@mail.google.com/mail/u/?authuser=a@b.test#all/1234567890abcdef'])expect(directContactRef({thread_ref})).toBe('');
 });
});

describe('read-only ledger state, separate from follow-up scheduling',()=>{
 const now=new Date('2026-12-08T03:00:00Z');
 it('never treats an empty or unverified ledger as verified not sent',()=>{
  expect(contactState([],now)).toMatchObject({requestStatus:'unverified',followupStatus:'unverified',lastCheckedAt:null,lastSentAt:null,ageDays:null});
  expect(contactState([{result:'sent',evidence_kind:'agent_report'}],now).requestStatus).toBe('unverified');
  expect(contactState([{result:'verified_not_sent',evidence_kind:'agent_report'}],now).requestStatus).toBe('unverified');
 });
 it('shows verified sends, age and due date independently, without authorizing sending',()=>{
  expect(contactState([mail('sent',{next_follow:'2026-12-07'})],now)).toMatchObject({requestStatus:'sent_waiting_reply',followupStatus:'followup_due',lastSentAt:'2026-12-01 10:00:00',lastCheckedAt:null,nextActionAt:'2026-12-07',responsibleAI:'fixture-ai',ageDays:6});
 });
 it('shows replies and documents while suppressing automatic follow-up',()=>{
  expect(contactState([mail('replied',{direction:'in',next_follow:'2026-12-07'})],now)).toMatchObject({requestStatus:'replied',followupStatus:'hold'});
  expect(contactState([mail('docs_received',{direction:'in'}),mail('sent')],now)).toMatchObject({requestStatus:'docs_received',followupStatus:'hold',lastRepliedAt:'2026-12-01 10:00:00'});
  expect(contactState([mail('sent',{event_at:'2026-12-03T00:00:00Z',next_follow:'2026-12-07'}),mail('docs_received',{direction:'in'})],now)).toMatchObject({requestStatus:'docs_received',followupStatus:'hold'});
 });
 it('retains uncertain, bounce and no-contact holds despite a newer sent record',()=>{
  for(const [result,status] of [['uncertain','uncertain'],['bounced','bounce'],['no_contact','hold']])expect(contactState([mail('sent'),{result}],now)).toMatchObject({requestStatus:status,followupStatus:'hold'});
 });
 it('uses chronological evidence and rejects invalid dates rather than manufacturing recency',()=>{
  expect(contactState([mail('sent'),mail('replied',{direction:'in',event_at:'2026-12-02T10:00:00Z'})],now).requestStatus).toBe('replied');
  expect(contactState([mail('sent',{event_at:'yesterday',sent_at:'',next_follow:'2026-02-30'})],now)).toMatchObject({lastSentAt:null,ageDays:null,nextActionAt:null,followupStatus:'unverified'});
 });
});
