import {describe,expect,it,vi} from 'vitest';
import {attachVerifiedContacts,renderPropertyCards} from '../unified-property-render';
import {searchParams} from '../unified-properties';
const ad='https://example.test/properties/123';
const direct='https://mail.google.com/mail/u/?authuser=test%40example.test#all/0123456789abcdef';
const filters=searchParams('https://example.test/api/private-kanashin');
describe('direct human contact links',()=>{
 it('keeps the property source and direct correspondence separate, with exact URL matching',async()=>{
  const all=vi.fn(async()=>({success:true,results:[{source_url:ad,thread_ref:direct}]}));
  const prepare=vi.fn(()=>({bind:()=>({all})}));
  const rows=await attachVerifiedContacts({prepare} as unknown as D1Database,[{id:'1',source:'notion',source_url:ad,name:'A'},{id:'2',source:'notion',source_url:'https://example.test/properties/456',name:'B'}]);
  expect(prepare.mock.calls.length).toBe(1);
  expect(rows[0].verified_contact_url).toBe(direct);
  expect(rows[1].verified_contact_url).toBeUndefined();
  const html=renderPropertyCards(filters,rows);
  expect(html).toContain('href="'+ad+'"');
  expect(html).toContain('href="'+direct+'"');
  expect(html).toContain('担当者メール');
  expect(html).toContain('担当者連絡・未確認');
 });
 it('never labels a Gmail or media inbox URL as the listing, and rejects search and wrong hosts',()=>{
  for(const source_url of [direct,'https://www.rakumachi.jp/message/123','https://example.test/search/','https://www.kenbiya.com/request/12/abc/']){
   const html=renderPropertyCards(filters,[{id:'1',source:'notion',source_url,name:'A',verified_contact_url:'https://example.test/inbox/123'}]);
   expect(html).not.toContain('href="'+source_url+'"');
   expect(html).toContain('掲載元・確認中');
   expect(html).toContain('担当者連絡・未確認');
  }
 });
});
