import {describe,it,expect,vi} from 'vitest';
import {marketTarget,queryMarketComps,category} from '../live-market-comps';
import {renderPropertyCards,archiveRows} from '../unified-property-render';
import {searchParams} from '../unified-properties';
describe('live comparable search',()=>{
 const target={property_id:'p',source_url:'https://example.test/p',pref:'埼玉県',city:'川越市',town:'砂',genre:'戸建て',land_m2:100,built_year:1990};
 it('does not substitute other categories or unknown location',async()=>{
  const prepare=vi.fn();
  const db={prepare} as unknown as D1Database;
  expect((await queryMarketComps(db,{...target,genre:'戸建て（古家付土地）'})).status).toBe('insufficient_target');
  expect((await queryMarketComps(db,{...target,city:null})).status).toBe('insufficient_target');
  expect(prepare).not.toHaveBeenCalled();
  expect(category('一棟マンション')).toBe('building');
 });
 it('keeps sold and listing separate, excludes subject, deduplicates exact ad, computes explicit land denominator',async()=>{
  const calls:{sql:string,args:unknown[]}[]=[];
  const a={record_id:'a',source_url:'https://example.test/a',price_man:1000,land_m2:100,source:'notion'};
  const db={prepare:(sql:string)=>({bind:(...args:unknown[])=>({all:async()=>{calls.push({sql,args});return {success:true,results:sql.includes('FROM comps')?[{record_id:'sold1',price_man:900,land_m2:100,source:'reins',event_date:'2026-06-18'}]:[{...a,record_id:'p'},a,{...a,record_id:'b'}]}}})})} as unknown as D1Database;
  const r=await queryMarketComps(db,target);
  expect(r.listing.length).toBe(1);expect(r.sold.length).toBe(1);
  expect(r.listing[0].unit_man_tsubo).toBe(33.1);
  expect(r.sold[0].source_url).toBeNull();
  expect(calls[0].sql).toContain("status='active'");expect(calls[1].sql).toContain("kind='sold'");
  expect(calls[1].args.slice(0,3)).toEqual(['埼玉県','川越市','house']);
 });
 it('renders lookup control in inventory and archived cards',()=>{
  const f=searchParams('https://x/?mode=inventory');
  expect(renderPropertyCards(f,[{...target,id:'p',source:'notion',name:'test'}])).toContain('data-live-market');
  expect(archiveRows('<section data-key="p1" data-tier="B"><h2>横浜市南区</h2><p class="lead">木造</p><button data-fav="p1">☆</button></section>',searchParams('https://x/?mode=archive')).body).toContain('data-live-market');
 });
});
