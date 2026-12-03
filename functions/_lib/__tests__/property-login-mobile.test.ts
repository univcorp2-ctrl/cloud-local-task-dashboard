// @vitest-environment jsdom
import {describe,it,expect} from 'vitest';
import {propertyLoginPage} from '../property-login';
const token='a'.repeat(64);
const path='/api/private-kanashin';
async function mount(hash=''){
 history.replaceState(null,'',path+hash);
 const html=await propertyLoginPage(true).text();
 document.body.innerHTML=new DOMParser().parseFromString(html,'text/html').body.innerHTML;
 new Function(html.match(/<script>([\s\S]+)<\/script>/)![1])();
}
const el=(id:string)=>document.getElementById(id)!;
const input=(id:string)=>el(id) as HTMLInputElement;
describe('registration link mobile recovery',()=>{
 it('keeps the fragment across reload and enables the form',async()=>{
  await mount('#invite='+token);
  expect(el('register').hidden).toBe(false);
  expect(input('reg-submit').disabled).toBe(false);
  expect(location.hash).toBe('#invite='+token);
  await mount(location.hash);
  expect(input('reg-submit').disabled).toBe(false);
 });
 it('offers URL paste instead of a disabled form and rejects wrong site',async()=>{
  await mount();el('show-register').click();
  expect(el('invite-help').hidden).toBe(false);expect(el('register').hidden).toBe(true);
  input('invite-url').value='https://other.example'+path+'#invite='+token;el('use-invite').click();
  expect(el('register').hidden).toBe(true);
  input('invite-url').value=location.origin+path+'#invite='+token;el('use-invite').click();
  expect(el('register').hidden).toBe(false);expect(input('reg-submit').disabled).toBe(false);
  expect(input('invite-url').value).toBe('');expect(location.hash).toBe('#invite='+token);
 });
});
