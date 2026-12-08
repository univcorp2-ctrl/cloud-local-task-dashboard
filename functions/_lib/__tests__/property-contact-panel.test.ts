import {expect,it,vi} from 'vitest';
import {renderUnified} from '../unified-property-render';
import {searchParams} from '../unified-properties';
import {onRequestGet} from '../../api/property-evidence';

it('reads the real owner API into the existing mail panel, with separate states and escaped evidence',async()=>{
 const owner='fixture-owner-key-at-least-24-characters';
 const listing='https://example.test/property/123';
 const events=[
  {record_id:'fixture-in',ai:'fixture-checker',direction:'in',result:'docs_received',event_at:'2026-12-02T03:00:00Z',evidence_kind:'gmail_message_read',counterpart:'<img src=x onerror=alert(1)>',thread_ref:'https://mail.google.com/mail/u/?authuser=second%40example.test#all/1234567890abcdee'},
  {record_id:'fixture-out',ai:'fixture-sender',direction:'out',result:'sent',event_at:'2026-12-01T03:00:00Z',evidence_kind:'gmail_message_read',thread_ref:'https://mail.google.com/mail/u/?authuser=first%40example.test#all/1234567890abcdef'},
 ];
 const db={prepare:(sql:string)=>({bind:()=>({all:async()=>{
  if(sql.includes('v_rank_active'))return {success:true,results:[{canonical_id:'fixture',source_url:listing}]};
  if(sql.includes('v_property_identity'))return {success:true,results:[]};
  if(sql.includes('FROM send_log'))return {success:true,results:events};
  throw Error('unexpected statement');
 }})})};
 const request=new Request('https://example.test/api/property-evidence?source=ranking&id=fixture&key=fixture',{headers:{Authorization:'Bearer '+owner}});
 const response=await onRequestGet({request,env:{TCC_ACCESS_TOKEN:owner,HIRO_DATA:db}} as never);
 expect(response.status).toBe(200);
 const data=await response.json();
 const page=new DOMParser().parseFromString(renderUnified(searchParams('https://example.test/?mode=ranked'),{total:1,limit:25,rows:[{id:'fixture',canonical_id:'fixture',source:'ranking',name:'Synthetic property'}]},[]),'text/html');
 document.body.innerHTML=page.body.innerHTML;localStorage.clear();
 const fetchFixture=vi.fn(async(input:string)=>Response.json(input.startsWith('/api/property-evidence')?data:{rows:[]}));
 new Function('window','document','localStorage','fetch',page.querySelector('script')!.textContent!)(window,document,localStorage,fetchFixture);
 for(let i=0;i<20;i++)await Promise.resolve();
 (document.querySelector('[data-evidence="mail"]') as HTMLElement).click();
 for(let i=0;i<20;i++)await Promise.resolve();
 const panel=document.querySelector('[data-evidence-body="mail"]')!;
 expect(panel.textContent).toContain('資料請求状態：資料受領の原証記録あり');
 expect(panel.textContent).toContain('フォロー状態：停止');
 expect(panel.textContent).toContain('横断照合日時：未取得');
 expect(panel.textContent).toContain('担当AI：fixture-checker');
 expect(panel.textContent).toContain('会社一致・全口座照合は未検証');
 expect(panel.textContent).toContain('fixture-in');
 expect(panel.textContent).toContain('<img src=x onerror=alert(1)>');
 expect(panel.querySelector('img')).toBeNull();
 expect([...panel.querySelectorAll('a')].map(a=>a.href)).toEqual(events.map(x=>x.thread_ref));
 expect(fetchFixture.mock.calls.every(([u])=>!u.startsWith('https:'))).toBe(true);
});
