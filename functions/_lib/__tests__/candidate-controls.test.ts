// @vitest-environment jsdom
import {describe,it,expect,vi} from 'vitest';
import {renderUnified} from '../unified-property-render';
import {searchParams} from '../unified-properties';
import {onRequestGet as evidence} from '../../api/property-evidence';
import {onRequestGet as exclusions,onRequestPost as change} from '../../api/property-exclusions';
const settle=async()=>{for(let i=0;i<12;i++)await Promise.resolve()};
describe('compact scores and candidate controls',()=>{
 it('puts listing and verified Drive buttons immediately below the title, above score and keeps mail/sale panels collapsed',()=>{
  const f=searchParams('https://example.test/?mode=ranked');
  const html=renderUnified(f,{total:2,limit:25,rows:[{id:'1',source:'ranking',name:'Test',score:75,raw_json:JSON.stringify({links:[{url:'https://example.test/ad/123'}],drive_url:'https://drive.google.com/drive/folders/fixture'})},{id:'2',source:'notion',name:'Missing',source_url:'javascript:alert(1)',drive_url:'https://untrusted.example/docs'}]},[]);
  const doc=new DOMParser().parseFromString(html,'text/html'),[card,missing]=Array.from(doc.querySelectorAll('section[data-key]'));
  expect(card.firstElementChild?.tagName).toBe('H2'); const top=card.firstElementChild!.nextElementSibling!;
  expect(top.className).toBe('property-top-actions');expect(html).toContain('.property-top-actions{display:flex;flex-wrap:wrap');expect(html).toContain('min-height:32px;padding:3px 8px');expect(top.querySelector('a[href="https://example.test/ad/123"]')).not.toBeNull();
  expect(top.querySelector('a[href="https://drive.google.com/drive/folders/fixture"]')).not.toBeNull();
  expect(top.querySelector('[data-evidence="mail"]')?.getAttribute('aria-expanded')).toBe('false');
  expect(card.querySelector('[data-evidence-body="mail"]')?.hasAttribute('hidden')).toBe(true);
  expect(card.querySelectorAll('a[href="https://example.test/ad/123"]')).toHaveLength(1);
  expect(missing.querySelector('.property-top-actions')?.textContent).toContain('資料・未取得／照合中');
  expect(missing.querySelector('a[href^="javascript:"]')).toBeNull();
  expect(missing.querySelector('a[href="https://untrusted.example/docs"]')).toBeNull();
 });

 it('renders exact proportional meters and separates unknown values',()=>{
  const f=searchParams('https://example.test/?mode=ranked');
  const html=renderUnified(f,{total:1,limit:25,rows:[{id:'1',source:'ranking',name:'Test',score:75,rank:'A',raw_json:JSON.stringify({scores:{'エリア':[11,22],'融資評価':[0,20]},angles:{'立地':{score:100}}})}]},[]);
  const doc=new DOMParser().parseFromString(html,'text/html'),p=doc.querySelector('details.score-detail')!;
  expect(p.querySelector('.total i')?.getAttribute('style')).toContain('width:75%');
  expect(p.querySelector('[aria-valuemax="22"] i')?.getAttribute('style')).toContain('width:50%');
  expect(p.querySelector('[aria-valuemax="20"] i')?.getAttribute('style')).toContain('width:0%');
  expect(p.querySelector('[aria-valuenow="100"] i')?.getAttribute('style')).toContain('width:100%');
  expect(p.querySelectorAll('.missing').length).toBe(9);expect(p.hasAttribute('open')).toBe(false);
 });
 it('hides/restores without changing favorite state; lazily shows evidence',async()=>{
  localStorage.clear();const f=searchParams('https://example.test/?mode=ranked');
  const html=renderUnified(f,{total:1,limit:25,rows:[{id:'1',source:'ranking',name:'Test',canonical_id:'canonical',score:75}]},[]);
  const parsed=new DOMParser().parseFromString(html,'text/html');document.body.innerHTML=parsed.body.innerHTML;
  let row:any=null;const stub=vi.fn(async(u:string,o:any)=>{if(u.startsWith('/api/property-evidence'))return Response.json({saleText:'recorded',saleEvents:[{at:'2026-11-28',result:'listing_ended'}],events:[{at:'2026-11-28',result:'受付確認',directLink:'https://mail.google.com/mail/u/0/#all/fixture'}],progress:{status:'返信待ち',nextAction:'返信確認',nextFollow:'2026-11-30'}});if(u==='/api/property-exclusions'){if(o.method==='POST'){const b=JSON.parse(o.body);row={exclusion_key:b.key,source_id:b.id,source:b.source,label:'Test',excluded:Number(b.excluded),revision:(row?.revision||0)+1};return Response.json({row})}return Response.json({rows:row?[row]:[]})}return Response.json({rows:[]})});
  new Function('window','document','localStorage','fetch',parsed.querySelector('script')!.textContent!)(window,document,localStorage,stub);await settle();
  const card=document.querySelector('section[data-key]')!;
  expect(card.querySelector('[data-exclude]')).not.toBeNull();
  (card.querySelector('[data-evidence="mail"]') as HTMLElement).click();await settle();expect(card.querySelector('[data-evidence-body="mail"] a')?.getAttribute('href')).toBe('https://mail.google.com/mail/u/0/#all/fixture');expect(card.querySelector('[data-evidence-body="mail"]')?.textContent).toContain('2026-11-30');
  (card.querySelector('[data-evidence="sale"]') as HTMLElement).click();await settle();expect(card.querySelector('[data-evidence-body="sale"]')?.textContent).toContain('listing_ended');
  (card.querySelector('[data-exclude]') as HTMLElement).click();await settle();expect(card.classList.contains('excluded-card')).toBe(true);
  (document.getElementById('excluded-only') as HTMLElement).click();expect(document.getElementById('excluded-results')?.hidden).toBe(false);
  (document.querySelector('[data-restore]') as HTMLElement).click();await settle();expect(card.classList.contains('excluded-card')).toBe(false);
  expect(stub.mock.calls.filter(([u,o])=>u==='/api/property-favorites'&&o.method==='POST')).toHaveLength(0);
 });
 it('keeps all new APIs private',async()=>{
 const env={TCC_ACCESS_TOKEN:'test-owner-token-at-least-24-characters',TCC_AGENT_TOKEN:'test-agent-token-at-least-24-characters'};for(const f of [evidence,exclusions,change]){const req=new Request('https://x/api/private',{method:f===change?'POST':'GET'});expect((await f({request:req,env} as never)).status).toBe(401);const agent=new Request(req.url,{method:req.method,headers:{Authorization:'Bearer '+env.TCC_AGENT_TOKEN}});expect((await f({request:agent,env} as never)).status).toBe(403)}
 });
});