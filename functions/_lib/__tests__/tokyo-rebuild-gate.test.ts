import {it,expect} from 'vitest';
import {searchParams,liveSql} from '../unified-properties';
import {renderUnified} from '../unified-property-render';
it('strict verified filters exclude unverified imports and known excluded aliases before pagination',()=>{
 const f=searchParams('https://x/?mode=inventory&bank=all&area=%E6%9D%B1%E4%BA%AC%E9%83%BD&genre=%E6%88%B8%E5%BB%BA&maxPrice=500&maxWalk=16&rebuild=verified&scored=yes');
 const q=liveSql(f);expect(f.rebuild).toBe('verified');expect(q.rows).toContain('rebuild_verification.evidence_ref');expect(q.count).toContain('property_exclusions');expect(q.rows).toContain('page.score DESC');
 const html=renderUnified(f,{total:0,limit:25,rows:[]},[]);expect(html).toContain('東京500万以下・再建築確認済');expect(html).toContain('該当する候補なし');
});
it('hold is not a verified ranking; known NG and exclusions filtered, cheap first',()=>{
 const f=searchParams('https://x/?mode=inventory&rebuild=hold&sort=price');
 const q=liveSql(f);expect(f.rebuild).toBe('hold');expect(q.count).toContain("NOT (lower(trim(COALESCE(rebuild_ok,''))) IN ('不可'");expect(q.rows).toContain('page.price_man ASC');expect(q.count).toContain('property_exclusions');
});
