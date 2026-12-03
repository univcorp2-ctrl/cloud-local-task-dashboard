// @vitest-environment jsdom
import {describe,it,expect,vi} from 'vitest';
import {propertyLoginPage} from '../property-login';
const token='a'.repeat(64);
const path='/api/private-kanashin';
const wait=()=>new Promise(resolve=>setTimeout(resolve,0));
async function mount(hash=''){
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({email:'fixture@example.test'})})));
 history.replaceState(null,'',path+hash);
 const html=await propertyLoginPage(true).text();
 document.body.innerHTML=new DOMParser().parseFromString(html,'text/html').body.innerHTML;
 new Function(html.match(/<script>([\s\S]+)<\/script>/)![1])();
 await wait();
}
const el=(id:string)=>document.getElementById(id)!;
const input=(id:string)=>el(id) as HTMLInputElement;
describe('registration link mobile recovery',()=>{
 it('keeps the fragment across reload and enables the form',async()=>{
  await mount('#invite='+token);
  expect(el('login').hidden).toBe(true);
  expect(el('show-register').hidden).toBe(true);
  expect(document.activeElement).toBe(el('reg-pass'));
  expect(el('register').hidden).toBe(false);
  expect(input('reg-submit').disabled).toBe(false);
  expect(input('reg-email').value).toBe('fixture@example.test');expect(input('reg-email').readOnly).toBe(true);
  expect(location.hash).toBe('#invite='+token);
  await mount(location.hash);
  expect(input('reg-submit').disabled).toBe(false);
  expect(input('reg-email').value).toBe('fixture@example.test');expect(input('reg-email').readOnly).toBe(true);
 });
 it('offers URL paste instead of a disabled form and rejects wrong site',async()=>{
  await mount();el('show-register').click();
  expect(el('invite-help').hidden).toBe(false);expect(el('register').hidden).toBe(true);
  input('invite-url').value='https://other.example'+path+'#invite='+token;el('use-invite').click();
  expect(el('register').hidden).toBe(true);
  input('invite-url').value=location.origin+path+'#invite='+token;el('use-invite').click();await wait();
  expect(el('register').hidden).toBe(false);expect(input('reg-submit').disabled).toBe(false);
  expect(input('reg-email').value).toBe('fixture@example.test');expect(input('reg-email').readOnly).toBe(true);
  expect(input('invite-url').value).toBe('');expect(location.hash).toBe('#invite='+token);
 });
});
