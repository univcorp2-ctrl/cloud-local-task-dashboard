import {describe,it,expect} from 'vitest';
import {saleStatus} from '../../api/property-evidence';
const now=new Date('2026-11-29T06:00:00Z'), t='2026-11-29T05:00:00Z', source_url='https://www.rakumachi.jp/listing/test';
const proof={result:'sale_confirmed',direction:'in',event_at:t,evidence_kind:'broker_reply',source_url,thread_ref:'https://www.rakumachi.jp/message/123456'};
const listing={result:'listing_verified',event_at:t,evidence_kind:'listing_identity_verified',source_url};
describe('sale status evidence gates',()=>{
 it('active alone or no evidence stays red',()=>expect(saleStatus([],now,'active').tone).toBe('red'));
 it('two independent proof types turn green',()=>expect(saleStatus([proof,listing],now).tone).toBe('green'));
 it('single proof, stale proof or mismatched ad stays red',()=>{expect(saleStatus([proof],now).tone).toBe('red');expect(saleStatus([proof,listing],new Date('2026-11-30T06:00:00Z')).tone).toBe('red');expect(saleStatus([proof,{...listing,source_url:'https://example.com/other'}],now).tone).toBe('red')});
 it('newer broken link wins',()=>expect(saleStatus([{result:'listing_link_invalid',event_at:'2026-11-29T05:30:00Z'},proof,listing],now).label).toContain('リンク異常'));
 it('does not promote ended DB state',()=>expect(saleStatus([proof,listing],now,'ended').tone).toBe('red'));
});
