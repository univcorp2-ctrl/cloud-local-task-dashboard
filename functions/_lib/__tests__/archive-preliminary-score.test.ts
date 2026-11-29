// @vitest-environment jsdom
import {it,expect} from 'vitest';

import {archiveRows,linkArchiveIdentity} from '../unified-property-render';
import {searchParams,liveSql,propertyDetailRow} from '../unified-properties';
it('reuses source-bound archive scores and rejects stale or changed records',async()=>{
 const base='<section data-key="p1" data-tier="B"><h2>横浜市南区</h2><p class="lead">木造</p><button data-fav="p1">☆</button></section>';
 const archive=archiveRows(base,searchParams('https://x/?mode=archive'));
 const row={property_id:'archive:p1',source_row_hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(base))),b=>b.toString(16).padStart(2,'0')).join(''),total_score:26,rank:'D',score_json:JSON.stringify({preliminary:true,missing:['土地値'],scores:{}})};
 const db={prepare:()=>({bind:()=>({all:async()=>({success:true,results:[row]})})})} as unknown as D1Database;
 const got=await linkArchiveIdentity(db,archive);
 expect(got.body).toContain('暫定 26点 / 100');expect(got.body).toContain('土地値');expect(got.body).not.toContain('総合 未採点');
 row.source_row_hash='wrong';expect((await linkArchiveIdentity(db,archive)).body).toContain('総合 未採点');
});
it('retains source JSON and selects only hash-bound preliminary scores',()=>{
 const q=liveSql(searchParams('https://x/?mode=inventory&scored=yes'));
 expect(q.rows).toContain('source_row_hash=properties.row_hash');expect(q.rows).toContain('raw_json,CASE WHEN');expect(q.rows).toContain('AS preliminary_json');
 const row=propertyDetailRow({property_id:'p',raw_json:'{"notion":{}}',preliminary_score:42,preliminary_json:'{"preliminary":true}',preliminary_rank:'C'},'property');
 expect(row?.score).toBe(42);expect((row as Record<string,unknown>|null)?.raw_json).toBe('{"notion":{}}');
});
