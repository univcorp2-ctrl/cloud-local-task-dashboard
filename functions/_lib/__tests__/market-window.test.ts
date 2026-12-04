// @vitest-environment node
const {DatabaseSync}=process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
import {describe,expect,it,vi} from 'vitest';
import {JSDOM} from 'jsdom';
import {estimateDemand,marketPriceSample,marketVolumes,marketWindow} from '../market-window';
import {onRequestGet} from '../../api/property-market-comps';
import {renderUnified} from '../unified-property-render';
import {searchParams} from '../unified-properties';

const t={pref:'埼玉県',city:'ふじみ野市',town:'大井'};
const asOf=new Date('2026-12-04T07:30:00Z');

describe('private market dashboard',()=>{
 it('uses a stable inclusive JST window, not browser locale',()=>{
  expect(marketWindow(asOf)).toEqual({from:'2026-09-06',through:'2026-12-04',days:90});
  expect(marketWindow(new Date('2026-12-03T15:00:00Z')).through).toBe('2026-12-04');
 });
 it('runs real SQLite against sparse D1-shaped records and never invents a sale from an ending',async()=>{
  const sqlite=new DatabaseSync(':memory:');
  sqlite.exec(`CREATE TABLE properties(property_id TEXT,source TEXT,status TEXT,listed_date TEXT,first_seen TEXT,last_seen TEXT,source_url TEXT,pref TEXT,city TEXT,town TEXT,genre TEXT);
  CREATE TABLE comps(comp_id TEXT,source TEXT,kind TEXT,pref TEXT,city TEXT,town TEXT,genre TEXT,deal_date TEXT);`);
  const add=sqlite.prepare('INSERT INTO properties VALUES(?,?,?,?,?,?,?,?,?,?,?)');
  for(const a of [['p1','active','2026-11-01','2026-11-03','2026-11-11','https://example.test/a'],['p2','active','2026-11-01','2026-11-04','2026-11-12','https://example.test/a'],['p3','active',null,'2026-11-10','2026-11-20',''],['p4','ended',null,'2026-09-01','2026-11-20',''],['p5','active','2026-08-01','2026-08-01','2026-08-18','']])add.run(a[0],'fixture',...a.slice(1),'埼玉県','ふじみ野市','大井','戸建て');
  const sale=sqlite.prepare('INSERT INTO comps VALUES(?,?,?,?,?,?,?,?)');
  sale.run('historical','reins','sold',t.pref,t.city,t.town,'house','2026-05-09');
  sale.run('ad','reins','listing',t.pref,t.city,t.town,'house','2026-11-03');
  const d1={prepare:(q:string)=>({bind:(...a:Parameters<ReturnType<InstanceType<typeof DatabaseSync>['prepare']>['all']>)=>({all:async()=>({success:true,results:sqlite.prepare(q).all(...a)})})})} as unknown as D1Database;
  const r=await marketVolumes(d1,t,['戸建て'],'house',asOf);
  expect(r.supply).toMatchObject({active_seen:2,published_new:1,first_observed_no_publish_date:1,observed_ads:4});
  expect(r.demand).toMatchObject({confirmed_sold:null,ended_observed:1,ended_unconfirmed:null,estimated:null,latest_city_sale:'2026-05-09'});
  expect(r.duration).toEqual({initial_date_mean_days:11,initial_date_n:1,observed_lower_mean_days:10,observed_lower_n:1,known_over_90:0,observed_over_90:0});
  sale.run('current','reins','sold',t.pref,t.city,t.town,'house','2026-11-10');
  sale.run('another_town','reins','sold',t.pref,t.city,'他町','house','2026-11-10');
  expect((await marketVolumes(d1,t,['戸建て'],'house',asOf)).demand).toMatchObject({confirmed_sold:1,ended_observed:1,estimated:null});
  sqlite.close();
 });
 it('only estimates on confirmed shared coverage, and shows the explicit price sample denominator',()=>{
  expect(estimateDemand(4,2,true)).toBe(5);
  expect(estimateDemand(4,2,false)).toBeNull();
  expect(estimateDemand(4,null,true)).toBeNull();
  expect(marketPriceSample([{unit_man_tsubo:10},{unit_man_tsubo:null},{unit_man_tsubo:20},{unit_man_tsubo:40},{unit_man_tsubo:50}])).toEqual({n:4,p25:17.5,median:30,p75:42.5});
 });
 it('renders the responsive property entry and rejects anonymous and agent market access',async()=>{
  const page=renderUnified(searchParams('https://example.test/?mode=inventory&detailId=example'),
    {total:1,limit:25,rows:[{id:'example',name:'テスト戸建',genre:'戸建て',address:'埼玉県ふじみ野市大井',source:'notion'}]},[]);
  expect(page).toContain('市場分析：需給・滞留・売出／成約事例');
  expect(page).toContain('掲載終了扱いの観測');
  expect(page).toContain("credentials:'same-origin'");
  expect(page).toContain('name="viewport"');
  const dom=new JSDOM(page,{url:'https://example.test/?mode=inventory&detailId=example',runScripts:'outside-only'});
  dom.window.fetch=vi.fn(async (url)=>({ok:true,json:async()=>String(url).startsWith('/api/property-market-comps')?{
    status:'ok',listing:[],sold:[],market:{window:marketWindow(asOf),scope:'町名一致',
      supply:{active_seen:3,published_new:1,first_observed_no_publish_date:1,sources:'reins',latest_observed:'2026-12-04'},
      demand:{confirmed_sold:2,ended_observed:1,ended_unconfirmed:null,estimated:null},
      duration:{initial_date_mean_days:83,initial_date_n:2,observed_lower_mean_days:26,observed_lower_n:1,known_over_90:1,observed_over_90:0}}
    }:{} })) as unknown as typeof fetch;
  for(const node of dom.window.document.querySelectorAll('script'))dom.window.eval(node.textContent??'');
  await vi.waitFor(()=>expect(dom.window.document.querySelector('[data-market-output]')?.textContent).toContain('確認済みREINS成約 2件'));
  expect(dom.window.document.querySelector('[data-market-output]')?.textContent).toContain('推定需要 未確認');
  expect(dom.window.document.querySelector('[data-market-output]')?.textContent).toContain('公開日基準 1件');
  dom.window.close();
  const token='fixture-only-agent-000000000000000';
  const req=(headers?:HeadersInit)=>new Request('https://example.test/api/property-market-comps?id=example&source=property',{headers});
  const context=(request:Request)=>({request,env:{TCC_AGENT_TOKEN:token}} as Parameters<typeof onRequestGet>[0]);
  expect((await onRequestGet(context(req()))).status).toBe(401);
  expect((await onRequestGet(context(req({Authorization:'Bearer '+token})))).status).toBe(403);
 });
});
