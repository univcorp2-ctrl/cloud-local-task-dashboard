import {expect,it} from 'vitest';
import {propertyTitle,renderUnified} from '../unified-property-render';
import {searchParams} from '../unified-properties';
const filters=searchParams('https://example.test/api/private-kanashin?mode=inventory');
const sample={id:'fixture',source:'notion',name:'サンプル戸建',source_url:'https://example.test/ad/42'};
const render=(raw:unknown)=>renderUnified(filters,{total:1,limit:25,rows:[{...sample,raw_json:JSON.stringify(raw)}]},[]);
it('uses structured source metadata consistently in title and card',()=>{
 const raw={notion:{'最寄り駅':'一本松駅','駅徒歩分数':'徒歩５分','建物構造':'木造'}};
 const h=render(raw);
 expect(h.match(/一本松駅 徒歩5分/g)).toHaveLength(2);
 expect(h).toContain('木造');
});
it('does not treat the walk from a bus stop as walking from the station',()=>{
 expect(propertyTitle({...sample,walk_min:4,raw_json:JSON.stringify({transport:'川越駅 バス20分 青木停留所 徒歩4分'})})).toContain('バス便');
});
it('flags contradictory minutes rather than selecting one silently',()=>{
 expect(propertyTitle({...sample,station:'川越駅 徒歩14分',walk_min:5})).toContain('川越駅 徒歩要照合');
});
it('requires human correspondence and checked date for negotiation numbers',()=>{
 const evidence={seller_floor_man:360,seller_consider_from_man:350,seller_consider_to_man:375};
 expect(render({negotiation_evidence:evidence})).not.toContain('350〜375万円');
 const html=render({negotiation_evidence:{...evidence,checked_at:'2026-12-03',source_url:'https://mail.google.com/mail/u/?authuser=fixture%40example.test#all/1234567890abcdef'}});
 expect(html).toContain('350〜375万円');
 expect(html).toContain('360万円');
 expect(render({negotiation_evidence:{...evidence,checked_at:'2026-12-03',source_url:'https://example.test/ad/42'}})).not.toContain('350〜375万円');
});
