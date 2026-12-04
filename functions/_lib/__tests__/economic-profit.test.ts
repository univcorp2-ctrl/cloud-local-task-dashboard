// @vitest-environment jsdom
import {describe,it,expect} from 'vitest';
import {calculateEconomicProfit,renderEconomicProfit,economicProfitScript} from '../economic-profit';
import {renderUnified,renderPropertyCards} from '../unified-property-render';
import {searchParams} from '../unified-properties';
describe('economic profit',()=>{
 it('distinguishes cash from market gain',()=>expect(calculateEconomicProfit({cf:800,principal:550,value0:45000,value1:46350}).economic).toBe(2700));
 it('marks missing, negative debt and inconsistent debt unknown',()=>{
 expect(calculateEconomicProfit({cf:0,principal:0,value0:100}).economic).toBeNull();
 expect(calculateEconomicProfit({cf:0,principal:0,value0:100,value1:100,debt0:-10}).net0).toBeNull();
 expect(calculateEconomicProfit({cf:10,principal:20,value0:100,value1:120,debt0:70,debt1:60}).economic).toBeNull();
 });
 it('calculates liquid gain without double counting principal',()=>{
 const r=calculateEconomicProfit({cf:40,principal:20,value0:500,value1:450,cost0:20,cost1:20,debt0:300,debt1:280,tax0:0,tax1:0,book:12});
 expect(r.economic).toBe(10);expect(r.net0).toBe(180);expect(r.net1).toBe(150);expect(r.liquid).toBe(10);expect(r.book).toBe(12);
 });
 it('keeps real zero and negative value change',()=>expect(calculateEconomicProfit({cf:0,principal:0,value0:300,value1:0}).economic).toBe(-300));
 it('requires provenance, escapes untrusted links and leaves listing price out',()=>{
 expect(renderEconomicProfit({price_man:500,economic_profit:{cf:80,principal:50,value0:100,value1:200,evidence_url:'javascript:alert(1)',review_status:'verified',as_of:'2026-12-04'}})).not.toContain('230万円');
 expect(renderEconomicProfit({economic_profit:{cf:80,principal:50,value0:100,value1:200,evidence_url:'https://example.com/evidence',review_status:'verified',as_of:'2026-12-04'}})).toContain('230万円');
 });
 it('renders all cards including fragments; manual trial does not require write',()=>{
 const f=searchParams('https://example.com/api/private-kanashin');
 const rows=[{id:'1',source:'notion',price_man:500,name:'test',raw_json:'{}'}];
 expect(renderPropertyCards(f,rows)).toContain('data-economic-profit');
 expect(renderUnified(f,{total:1,rows,limit:25},[])).toContain('calculateEconomicProfitClient');
 document.body.innerHTML=renderEconomicProfit();
 expect(document.querySelector('[data-profit-input]')).toBeNull();
 new Function('document',economicProfitScript)(document);
 const panel=document.querySelector<HTMLDetailsElement>('[data-profit-lazy]')!;
 panel.open=true;panel.dispatchEvent(new Event('toggle'));
 expect(panel.querySelectorAll('[data-profit-input]')).toHaveLength(11);
 for(const [key,value] of Object.entries({cf:40,principal:20,value0:500,value1:450})){
 const input=document.querySelector<HTMLInputElement>('[data-profit-input="'+key+'"]')!;input.value=String(value);input.dispatchEvent(new Event('input',{bubbles:true}));
 }
 expect(document.querySelector('[data-profit-result="economic"]')?.textContent).toBe('10万円');
 expect(document.querySelector('[data-profit-result="liquid"]')?.textContent).toBe('調査中');
 expect(document.querySelector('[data-profit-status]')?.textContent).toContain('未保存');
 });
});
