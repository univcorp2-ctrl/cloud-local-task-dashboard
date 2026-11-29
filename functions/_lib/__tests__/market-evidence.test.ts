// @vitest-environment jsdom
import {it,expect} from 'vitest';
import {searchParams} from '../unified-properties';
import {renderPropertyCards} from '../unified-property-render';
it('separates actual comparables, preserves legacy estimates and permits only safe source links',()=>{
 const raw={market_listing:'中央値8.7%',market_contract:'未取得',sale_now:'1,962万で売却 ≒ +848万（土地出口）',comparables:{listing:[{name:'比較A',price_man:1200,gross_yield:8,source_url:'https://example.com/a'}],contract:[{name:'比較B',price_man:1100,source_url:'javascript:alert(1)'}]}};
 const doc=new DOMParser().parseFromString(renderPropertyCards(searchParams('https://x/?mode=ranked'),[{id:'1',source:'ranking',raw_json:JSON.stringify(raw)}]),'text/html');
 const groups=doc.querySelectorAll('.market-group');expect(groups[0].textContent).toContain('比較A');expect(groups[0].textContent).not.toContain('比較B');expect(groups[1].textContent).toContain('比較B');expect(groups[0].querySelector('a')?.href).toBe('https://example.com/a');expect(groups[1].querySelector('a')).toBeNull();expect(doc.querySelector('.market-exits')?.textContent).toContain('1,962万円');expect(doc.querySelector('.market-exits')?.textContent).toContain('+848万円');expect(groups[2].textContent).toContain('個別事例未取得');
});
