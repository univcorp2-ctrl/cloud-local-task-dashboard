import {describe,it,expect} from 'vitest';
import {liveSql,searchParams} from '../unified-properties';
const url='https://example.test/api/private-kanashin?mode=inventory&area=%E7%A5%9E%E5%A5%88%E5%B7%9D%E7%9C%8C&genre=%E6%88%B8%E5%BB%BA&maxPrice=1000';
describe('property quality gates',()=>{
 it('excludes explicit terminal, excluded and non-rebuildable rows from raw active inventory',()=>{
  const q=liveSql(searchParams(url));
  for(const term of ['販売終了','成約済','売却済','募集終了','重複統合済','property_exclusions','property_listing_archive','再建築不可'])expect(q.count).toContain(term);
  expect(q.count).not.toContain('investment_verification');
  expect((q.count.match(/\?/g)||[]).length).toBe(q.args.length);
 });
 it('does not consider AI rank or asking discount proof of comparable-transaction discount',()=>{
  const q=liveSql(searchParams(url+'&qualified=1'));
  for(const term of ['adjusted_market_price_man','closed_comps','COUNT(DISTINCT','>=3','>=20','>=18','confirmed_available','walk_min BETWEEN 0 AND 14','legal_frontage_m','all_green','sediment_red_ref','sediment_yellow_ref','planning_ref','water_ref','building_ref'])expect(q.rows).toContain(term);
  expect(q.rows).toContain('verified_discount_pct');
  expect(searchParams(url.replace('inventory','ranked')+'&qualified=1').mode).toBe('inventory');
  expect((q.count.match(/\?/g)||[]).length).toBe(q.args.length);
 });
});
