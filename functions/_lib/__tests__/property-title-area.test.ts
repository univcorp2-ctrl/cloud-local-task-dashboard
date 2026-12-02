import {describe,it,expect} from 'vitest';
import {propertyTitle,renderUnified,archiveRows,renderPropertyCards} from '../unified-property-render';
import {searchParams,liveSql} from '../unified-properties';
describe('standard property titles and sticky area filters',()=>{
 it('uses six fields, year-only age and total ask per land tsubo',()=>{
  expect(propertyTitle({name:'Test',station:'越生駅',walk_min:12,built_year:1994,structure:'木造',land_m2:274.01,price_man:348},2026)).toBe('Test｜越生駅 徒歩12分｜築約32年（1994年築）｜木造｜土地82.9坪（274㎡）｜売価坪単価4.2万円/坪');
 });
 it('reads ranked source fields, never turns bus into station walk',()=>{
  const r={name:'A',station:'駅 バス29分 バス停徒歩8分',built_text:'築39年',structure:'木造',price_text:'2,780万円',raw_json:JSON.stringify({land:'土地128.81㎡'})};
  expect(propertyTitle(r,2026)).toContain('バス停徒歩8分（バス便）｜築39年｜木造｜土地39坪（128.8㎡）｜売価坪単価71.3万円/坪');
  expect(propertyTitle({name:'A',land_m2:0,price_man:300})).toBe('A｜駅徒歩調査中｜築年数調査中｜構造調査中｜土地面積調査中｜坪単価調査中');
  expect(renderPropertyCards(searchParams('https://x/'),[{name:'<script>',source:'notion'}])).not.toContain('<h2><script>');
 });
 it('preserves filters and applies other Kanto to inventory and ranking',()=>{
  const f=searchParams('https://x/?mode=inventory&bank=jfc&area=other-kanto&maxPrice=1000');
  expect(f.area).toBe('other-kanto');
  const q=liveSql(f);expect(q.rows).toContain('pref IN (?,?,?,?)');
  expect(q.args.filter(x=>x==='埼玉県')).toHaveLength(2);
  const rank=liveSql(searchParams('https://x/?mode=ranked&area=other-kanto'));expect(rank.args).toEqual(expect.arrayContaining(['埼玉県%','茨城県%','栃木県%','群馬県%']));
  const html=renderUnified(f,{total:0,rows:[],limit:25},[]);
  expect(html).toContain('<div class="favbar"><nav class="area-quick"');
  expect(html).toContain('area=other-kanto');expect(html).toContain('bank=jfc');expect(html).toContain('maxPrice=1000');
 });
 it('formats archive without changing original signature and filters other Kanto',()=>{
  const base='<section data-key="p1"><h2>埼玉県川越市</h2><p class="lead">新河岸駅 徒歩15分｜築52年｜木造｜土地67.65㎡</p><span>価格</span><b>498万円</b></section><section data-key="p2"><h2>東京都</h2></section>';
  const a=archiveRows(base,searchParams('https://x/?mode=archive&area=other-kanto'));
  expect(a.total).toBe(1);expect(a.body).toContain('埼玉県川越市｜新河岸駅 徒歩15分｜築52年｜木造｜土地20.5坪（67.7㎡）｜売価坪単価24.3万円/坪');expect(a.signatureInputs.p1).toContain('<h2>埼玉県川越市</h2>');
 });
});
