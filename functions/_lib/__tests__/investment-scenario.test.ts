import {describe,expect,it} from 'vitest';
import {JSDOM} from 'jsdom';
import {financingScenario,investmentScenarioScript,renderInvestmentScenario} from '../investment-scenario';
describe('investment scenario',()=>{
 it('separates principal, interest, DSCR, ICR and cash at both LTVs',()=>{
  const full=financingScenario(500,40,55,0,5.45,15,false)!;
  const over=financingScenario(500,40,55,0,5.45,15,true)!;
  expect(full.dscr).toBeCloseTo(55/full.debtService);
  expect(full.icr).toBeCloseTo(55/full.interest);
  expect(over.cash).toBe(0);
  expect(full.cash).toBe(40);
  expect(over.residual!).toBeLessThan(full.residual!);
  expect(full.residualRate).toBeCloseTo(full.residual!/5);
  expect(financingScenario(500,40,null,0,5.45,15,false)?.residual).toBeNull();
  expect(financingScenario(500,40,55,0,0,10,false)?.icr).toBeNull();
 });
 it('opens compact analysis and recalculates two old-property financing choices',()=>{
  const dom=new JSDOM(renderInvestmentScenario(500,1970,'木造')+'<script>'+investmentScenarioScript+'</script>',{runScripts:'dangerously'});
  const box=dom.window.document.querySelector('details')!;
  expect(box.querySelector('summary')?.textContent).toBe('分析');
  box.open=true; box.dispatchEvent(new dom.window.Event('toggle'));
  expect(box.querySelectorAll('.investment-output .investment-card')).toHaveLength(2);
  const n=box.querySelector<HTMLInputElement>('[data-inv=noi]')!;
  n.value='55';n.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  expect(box.querySelector('.investment-output')?.textContent).toContain('手残り÷買値');
  dom.window.close();
 });
});
