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
 it('opens the email and password form directly from the ordinary login page',async()=>{
  await mount();el('show-register').click();
  expect(el('register').hidden).toBe(false);expect(input('reg-submit').disabled).toBe(false);
  expect(input('reg-email').readOnly).toBe(false);
  expect(document.getElementById('invite-url')).toBeNull();
  expect(location.hash).toBe('');
  const fetchMock=vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ challenge: 'a'.repeat(32) }),{status:202}));
  input('reg-email').value='fixture@example.test';
  input('reg-pass').value=input('reg-confirm').value='fixture-password';
  el('register').dispatchEvent(new Event('submit',{cancelable:true}));
  await wait();
  expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({action:'send_code',email:'fixture@example.test'});
  expect(el('code-fields').hidden).toBe(false);
  input('reg-code').value='12345678';
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({error:'invalid_registration_code'}),{status:403}));
  el('register').dispatchEvent(new Event('submit',{cancelable:true}));
  await wait();
  expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({
   action:'confirm_code',email:'fixture@example.test',password:'fixture-password',challenge:'a'.repeat(32),code:'12345678',
  });
  expect(el('reg-status').textContent).toContain('確認コード');
 });
});
