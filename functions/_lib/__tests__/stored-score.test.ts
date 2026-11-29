import {describe,it,expect} from 'vitest';
import {searchParams,liveSql,propertyDetailRow,matchesGenre} from '../unified-properties';
describe('stored score handling',()=>{
 it('defaults inventory to score but preserves explicit new order and filters',()=>{
  expect(searchParams('https://x/?mode=inventory').sort).toBe('score');
  expect(searchParams('https://x/?mode=new').sort).toBe('new');
  expect(searchParams('https://x/?mode=inventory&sort=new').sort).toBe('new');
  const f=searchParams('https://x/?mode=inventory&scored=yes&genre=戸建'),q=liveSql(f);
  expect(q.count).toContain('IS NOT NULL');expect(q.rows).toContain('AS score,raw_json');expect(q.rows).not.toContain('CAST(json_extract');
  expect(liveSql({...f,scored:'no'}).count).toContain('IS NULL');expect(matchesGenre('戸建','HOUSE_RESIDENTIAL','物件')).toBe(true);
 });
 it('retains stored numeric score in favorites and detail, distinguishes zero and missing',()=>{
  const row={property_id:'1',source:'notion',raw_json:JSON.stringify({notion:{'総合点':52,'総合ランク':'B'}})};
  expect(propertyDetailRow(row,'property')).toMatchObject({score:52,rank:'B'});
  for(const [v,expected] of [[0,0],['未採点',null],['0',null],[null,null],[101,null]])expect(propertyDetailRow({...row,raw_json:JSON.stringify({notion:{'総合点':v}})},'property')?.score).toBe(expected);
  expect(propertyDetailRow({...row,total_score:75,rank:'A'},'ranking')).toMatchObject({score:75,rank:'A'});
 });
});