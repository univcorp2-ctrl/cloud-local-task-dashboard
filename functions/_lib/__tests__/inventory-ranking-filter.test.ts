import {it,expect} from 'vitest';
import {searchParams,liveSql} from '../unified-properties';
import {renderUnified} from '../unified-property-render';
it('defaults to score sorted all inventory and clears stale filters on quick navigation',()=>{
 const f=searchParams('https://x/api/private-kanashin?bank=all&genre=%E6%88%B8%E5%BB%BA');
 expect(f.mode).toBe('inventory');expect(f.sort).toBe('score');
 const q=liveSql(f);expect(q.rows).toContain('score DESC');expect(q.rows).not.toContain('v_rank_active');
 const newF=searchParams('https://x/?mode=new&genre=%E6%88%B8%E5%BB%BA');expect(newF.sort).toBe('new');
 expect(liveSql(newF).rows).toContain("first_seen>=date('now','+9 hours','-1 day')");
 const filter=searchParams('https://x/?mode=inventory&maxPrice=1000&minYield=8.5&maxWalk=16&rebuild=yes');
 const x=liveSql(filter);expect(x.args).toEqual([1000,8.5,16,1000,8.5,16]);expect(x.rows).toContain('price_man<=?');expect(x.rows).toContain('gross_yield>=?');expect(x.rows).toContain('walk_min BETWEEN 0 AND ?');
 const html=renderUnified(filter,{total:25,limit:25,rows:[]},[]);
 expect(html).toContain('戸建1000万円以下');expect(html).toContain('新着戸建');expect(html).toContain('maxPrice=1000');expect(html).not.toContain('maxPrice=undefined');
});
it('links the filtered recommendation view to a separate discovery query on the same dashboard',()=>{
 const primary=searchParams('https://x/?mode=ranked&bank=all&genre=戸建&area=東京都');
 const html=renderUnified(primary,{total:8,limit:25,rows:[]},[]);
 expect(html).toContain('戸建の調査候補');
 expect(html).toContain('mode=discovery');
 const discovery=searchParams('https://x/?mode=discovery&bank=all&genre=戸建&area=東京都&maxPrice=1500');
 expect(discovery.mode).toBe('discovery');
 const q=liveSql(discovery);
 expect(q.count).toContain("source_url LIKE 'https://%'");
 expect(q.count).toContain('property_exclusions');
 expect(q.count).toContain('rebuild_ok');
 expect(q.args).toContain(1500);
 expect(q.args).toContain('東京都');
});
