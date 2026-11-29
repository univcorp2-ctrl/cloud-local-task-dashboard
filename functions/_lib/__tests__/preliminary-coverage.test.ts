import {describe,it,expect,vi} from 'vitest';
import {searchParams,liveSql,propertyDisplayScore} from '../unified-properties';
import {renderUnified} from '../unified-property-render';
describe('preliminary score coverage',()=>{
it('uses current row hash, correct formula, numeric existing score and keeps inventory accessible',()=>{
const f=searchParams('https://x/?mode=inventory&genre=戸建');expect(f.sort).toBe('score');const q=liveSql(f);expect(q.rows).toContain('ps.source_row_hash=properties.row_hash');expect(q.rows).toContain('property_preliminary_scores');expect(q.rows).toContain('score_source');expect(q.count).not.toContain('property_preliminary_scores');expect(searchParams('https://x/?mode=inventory&genre=戸建&sort=new').sort).toBe('new');
});
it('labels missing evidence rather than presenting provisional as final',()=>{
const f=searchParams('https://x/?mode=inventory&genre=戸建');
const h=renderUnified(f,{total:1,limit:25,rows:[{id:'x',source:'muse',score:15,score_source:'preliminary',raw_json:JSON.stringify({preliminary:true,missing:['家賃・利回り'],scores:{'エリア':[15,22]}})}]},[]);
expect(h).toContain('暫定 15点');expect(h).toContain('正式推薦ではありません');expect(h).toContain('家賃・利回り');expect(h).toContain('根拠不足');
});
it('keeps stored score, reads matching preliminary for details',async()=>{
const bind=vi.fn(()=>({all:async()=>({success:true,results:[{total_score:15,score_json:'{"preliminary":true}'}]})})),prepare=vi.fn(()=>({bind})),db={prepare} as unknown as D1Database;
expect((await propertyDisplayScore(db,{raw_json:'{"notion":{"総合点":57}}'})).score).toBe(57);expect(prepare).not.toHaveBeenCalled();
expect((await propertyDisplayScore(db,{property_id:'x',row_hash:'h',raw_json:'{}'})).score).toBe(15);expect(bind).toHaveBeenCalledWith('x','h','c76284c9d92c6a7ab55593a0f5d117764dd74e14');
});
});