import {describe,expect,it} from 'vitest';
/* @vitest-environment jsdom */
import { financingScenario, renderInvestmentScenario, investmentScenarioScript } from '../investment-scenario';

describe('compact investment analysis',()=>{
 it('shows two comparable financing choices, period and stress controls',()=>{
  const d=document;
  d.body.innerHTML=renderInvestmentScenario(500,1982,'木造');
  window.eval(investmentScenarioScript);
  const field=(key:string)=>d.querySelector<HTMLInputElement>('[data-inv="'+key+'"]')!;
  field('noi').value='48';
  field('noi').dispatchEvent(new Event('input',{bubbles:true}));
  expect(d.querySelectorAll('.investment-card')).toHaveLength(2);
  expect(d.querySelector('.investment-output')?.textContent).toContain('DSCR');
  expect(d.querySelector('.investment-output')?.textContent).toContain('ICR');
  const base=d.querySelector('.investment-residual')?.textContent;
  field('stress').checked=true;
  field('stress').dispatchEvent(new Event('input',{bubbles:true}));
  expect(d.querySelector('.investment-residual')?.textContent).not.toBe(base);
  expect(d.querySelector('[data-inv="years"]')?.textContent).not.toContain('30年');
  d.body.replaceChildren();
 });
 it('keeps unverified NOI blank instead of assuming rent or cash flow',()=>{
  expect(financingScenario(500,40,null,0,5.45,15,false)?.residual).toBeNull();
  expect(financingScenario(500,40,48,0,5.45,15,false)?.cash).toBe(40);
  expect(financingScenario(500,40,48,0,5.45,15,true)?.cash).toBe(0);
 });
});
