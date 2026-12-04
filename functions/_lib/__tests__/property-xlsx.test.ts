import {describe,it,expect} from 'vitest';
import {unzipSync,strFromU8} from 'fflate';
import {writeWorkbook} from '../property-xlsx';
import {onRequestGet} from '../../api/property-export';
import {searchParams,liveSql} from '../unified-properties';
import {renderUnified} from '../unified-property-render';
describe('private Excel export',()=>{
 it('writes numeric cells, unicode, safe formula-like text and both sheets',async()=>{
  const chunks:Uint8Array[]=[];
  await writeWorkbook([{name:'全登録行',headers:['価格','名称'],rows:async function*(){yield [780,'=1+1<&'];yield [499,'二宮']}},{name:'お気に入り',headers:['名称'],rows:async function*(){yield ['三沢']}}],b=>chunks.push(b));
  const b=new Uint8Array(chunks.reduce((n,c)=>n+c.length,0));let o=0;for(const c of chunks){b.set(c,o);o+=c.length}
  const files=unzipSync(b);const s=strFromU8(files['xl/worksheets/sheet1.xml']);expect(s).toContain('<v>780</v>');expect(s).toContain('=1+1&lt;&amp;');expect(s).not.toContain('<f>');expect(s).toContain('A1:B3');expect(strFromU8(files['xl/workbook.xml'])).toContain('お気に入り');
 });
 it('requires owner authorization and rejects agent access',async()=>{
  const owner='o'.repeat(32),agent='a'.repeat(32),env={TCC_ACCESS_TOKEN:owner,TCC_AGENT_TOKEN:agent};
  const call=(headers:Record<string,string>)=>onRequestGet({request:new Request('https://example.com/api/property-export',{headers}),env} as never);
  expect((await call({})).status).toBe(401);
  expect((await call({Authorization:'Bearer '+agent})).status).toBe(403);
 });
 it('shows export links and keeps hold entries out of default inventory',()=>{
  const f=searchParams('https://x/?mode=inventory&bank=all');
  expect(liveSql(f).rows).toContain("status='active'");
  expect(liveSql(searchParams('https://x/?mode=inventory&pending=1')).rows).toContain("status='hold'");
  const html=renderUnified(f,{total:0,rows:[],limit:25},[]);
  for(const scope of ['favorites','other','all'])expect(html).toContain('/api/property-export?scope='+scope);
 });
});
