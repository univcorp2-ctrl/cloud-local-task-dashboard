// @vitest-environment node
import {describe,it,expect,vi,afterEach} from 'vitest';
import {generateKeyPair,exportJWK,SignJWT} from 'jose';
import {googleStart,googleCallback,googleConfigured,googleSessionValid,returnPath,GOOGLE_REDIRECT} from '../google-owner';
import {authorize} from '../auth';
import {propertyLoginPage} from '../property-login';
const env={GOOGLE_CLIENT_ID:'fixture.apps.googleusercontent.com',GOOGLE_CLIENT_SECRET:'fixture-not-a-secret',GOOGLE_OWNER_EMAIL:'fixture-owner@gmail.com',GOOGLE_SESSION_SECRET:'fixture-not-production-000000000000000000',TCC_AGENT_TOKEN:'fixture-agent-token-0000000000000000'};
const origin='https://cloud-local-task-dashboard.pages.dev';
const target='/api/private-kanashin?bank=kanashin&mode=archive';
const start=()=>googleStart(new Request(origin+'/api/google/start?return='+encodeURIComponent(target)),env);
afterEach(()=>vi.unstubAllGlobals());
describe('Google owner OIDC',()=>{
 it('disabled until configured, no open redirect and no login button for missing configuration',async()=>{
  expect(googleConfigured({})).toBe(false);expect(googleConfigured({...env,GOOGLE_OWNER_EMAIL:'someone@example.com'})).toBe(false);
  expect(returnPath('https://evil.example')).toBe('/api/private-kanashin?bank=all');
  expect(returnPath('//evil.example')).toBe('/api/private-kanashin?bank=all');
  expect(returnPath('/api/private-kanashin?fragment=1')).toBe('/api/private-kanashin?bank=all');
  expect(await propertyLoginPage(false).text()).not.toContain('/api/google/start?return=');
  expect(await propertyLoginPage(true,target).text()).toContain('Googleアカウントでログイン');
  expect((await googleStart(new Request(origin+'/api/google/start'),{})).status).toBe(503);
 });
 it('state/nonce/PKCE and Google signed identity, original URL and persistent owner-only cookie',async()=>{
  const kp=await generateKeyPair('RS256');const jwk={...await exportJWK(kp.publicKey),kid:'fixture-key',alg:'RS256',use:'sig'};
  const begin=await start();expect(begin.status).toBe(302);
  const to=new URL(begin.headers.get('Location')!);expect(to.origin).toBe('https://accounts.google.com');
  expect(to.searchParams.get('redirect_uri')).toBe(GOOGLE_REDIRECT);expect(to.searchParams.get('scope')).toBe('openid email');expect(to.searchParams.get('code_challenge_method')).toBe('S256');
  const state=to.searchParams.get('state')!,nonce=to.searchParams.get('nonce')!,tx=begin.headers.get('Set-Cookie')!.split(';')[0];
  const callback=(s=state)=>new Request(GOOGLE_REDIRECT+'?code=fixture&state='+s,{headers:{Cookie:tx}});
  const mock=vi.fn(async(input:RequestInfo|URL)=>{if(String(input).includes('/certs'))return Response.json({keys:[jwk]});return Response.json({id_token:await new SignJWT({nonce,email:env.GOOGLE_OWNER_EMAIL,email_verified:true}).setProtectedHeader({alg:'RS256',kid:'fixture-key'}).setIssuer('https://accounts.google.com').setAudience(env.GOOGLE_CLIENT_ID).setSubject('fixture-subject').setIssuedAt().setExpirationTime('5m').sign(kp.privateKey)});});
  vi.stubGlobal('fetch',mock);
  expect((await googleCallback(callback('0'.repeat(64)),env)).status).toBe(403);expect(mock).not.toHaveBeenCalled();
  const good=await googleCallback(callback(),env);expect(good.status).toBe(303);expect(good.headers.get('Location')).toBe(target);
  const c=good.headers.getSetCookie().find(x=>x.startsWith('__Host-tcc_google='))!;expect(c).toContain('Max-Age=2592000');expect(c).toContain('HttpOnly');expect(c).toContain('Secure');expect(c).toContain('SameSite=Lax');
  const req=new Request(origin+target,{headers:{Cookie:c.split(';')[0]}});
  expect(await googleSessionValid(req,env)).toBe(true);expect(await authorize(req,env)).toEqual({ok:true,actor:'owner',via:'google'});
  expect(await googleSessionValid(req,{...env,GOOGLE_OWNER_EMAIL:'different@gmail.com'})).toBe(false);
  expect(await googleSessionValid(new Request(origin+target,{headers:{Cookie:c.split(';')[0]+'x'}}),env)).toBe(false);
  expect(await authorize(new Request(origin+target,{headers:{Cookie:c.split(';')[0],Authorization:'Bearer '+env.TCC_AGENT_TOKEN}}),env)).toEqual({ok:true,actor:'agent',via:'bearer'});
  expect((await googleCallback(callback(),{...env,GOOGLE_OWNER_EMAIL:'different@gmail.com'})).status).toBe(403);
 });
});