/** Google OIDC for the existing owner dashboard. Disabled until explicit server configuration. */
import { createRemoteJWKSet, jwtVerify, SignJWT, type JWTPayload } from 'jose';
export interface GoogleEnv {
 GOOGLE_CLIENT_ID?:string; GOOGLE_CLIENT_SECRET?:string; GOOGLE_OWNER_EMAIL?:string;
 GOOGLE_OWNER_SUB?:string; GOOGLE_SESSION_SECRET?:string;
}
const ORIGIN='https://cloud-local-task-dashboard.pages.dev';
export const GOOGLE_REDIRECT=ORIGIN+'/api/google/callback';
const SESSION='__Host-tcc_google', STATE='__Host-tcc_google_state';
const ISS='tcc-google-owner', LIFE=30*86400;
const key=(env:GoogleEnv)=>new TextEncoder().encode(env.GOOGLE_SESSION_SECRET||'');
const email=(env:GoogleEnv)=>(env.GOOGLE_OWNER_EMAIL||'').trim().toLowerCase();
export function googleConfigured(env:GoogleEnv){
 return Boolean(env.GOOGLE_CLIENT_ID?.endsWith('.apps.googleusercontent.com')&&env.GOOGLE_CLIENT_SECRET&&
  (env.GOOGLE_OWNER_SUB?.trim()||/^[^\s@]+@gmail\.com$/.test(email(env)))&&(env.GOOGLE_SESSION_SECRET?.length||0)>=32);
}
const getCookie=(r:Request,name:string)=>{const s=(r.headers.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='));return s?.slice(name.length+1)||''};
const cookie=(n:string,v:string,age:number)=>n+'='+v+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Lax';
export const clearGoogleSession=()=>cookie(SESSION,'',0);
const headers=()=>new Headers({'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'});
const message=(s:string,status:number)=>new Response(s,{status,headers:{...Object.fromEntries(headers()),'Content-Type':'text/plain; charset=utf-8'}});
function random(){const b=crypto.getRandomValues(new Uint8Array(32));return Array.from(b,n=>n.toString(16).padStart(2,'0')).join('')}
async function challenge(v:string){const b=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)));return btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
export function returnPath(value:string|null):string {
 try{if(!value||value.length>1800||!value.startsWith('/')||value.startsWith('//'))return '/api/private-kanashin?bank=all';
 const u=new URL(value,ORIGIN);if(u.origin!==ORIGIN||u.pathname!=='/api/private-kanashin'||u.searchParams.has('fragment'))return '/api/private-kanashin?bank=all';
 return u.pathname+u.search;
 }catch{return '/api/private-kanashin?bank=all'}
}
function ownerMatches(p:JWTPayload,env:GoogleEnv){
 if(typeof p.sub!=='string'||!p.sub||p.email_verified!==true)return false;
 if(env.GOOGLE_OWNER_SUB?.trim()&&p.sub!==env.GOOGLE_OWNER_SUB.trim())return false;
 if(email(env)&&String(p.email||'').toLowerCase()!==email(env))return false;
 return Boolean(env.GOOGLE_OWNER_SUB?.trim()||email(env));
}
async function sign(p:JWTPayload,env:GoogleEnv,aud:string,seconds:number){
 return new SignJWT(p).setProtectedHeader({alg:'HS256',typ:'JWT'}).setIssuer(ISS).setAudience(aud).setIssuedAt().setExpirationTime(Math.floor(Date.now()/1000)+seconds).sign(key(env));
}
async function verify(v:string,env:GoogleEnv,aud:string){
 return (await jwtVerify(v,key(env),{issuer:ISS,audience:aud,algorithms:['HS256'],requiredClaims:['exp','iat']})).payload;
}
export async function googleSessionValid(r:Request,env:GoogleEnv){
 if(!googleConfigured(env))return false;
 const v=getCookie(r,SESSION);if(!v)return false;
 try{return ownerMatches(await verify(v,env,'session'),env)}catch{return false}
}
export async function googleStart(r:Request,env:GoogleEnv){
 if(!googleConfigured(env)||new URL(r.url).origin!==ORIGIN)return message('Googleログインは未設定です。',503);
 const state=random(),nonce=random(),verifier=random(),dest=returnPath(new URL(r.url).searchParams.get('return'));
 const signed=await sign({state,nonce,verifier,dest},env,'oauth-state',600);
 const u=new URL('https://accounts.google.com/o/oauth2/v2/auth');
 u.search=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID!,redirect_uri:GOOGLE_REDIRECT,response_type:'code',scope:'openid email',state,nonce,code_challenge:await challenge(verifier),code_challenge_method:'S256',prompt:'select_account'}).toString();
 const h=headers();h.set('Location',u.href);h.set('Set-Cookie',cookie(STATE,signed,600));return new Response(null,{status:302,headers:h});
}
const googleKeys=createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
export async function googleCallback(r:Request,env:GoogleEnv){
 if(!googleConfigured(env)||new URL(r.url).origin!==ORIGIN)return message('Googleログインは未設定です。',503);
 const u=new URL(r.url),code=u.searchParams.get('code'),state=u.searchParams.get('state');
 try{
  if(!code||!state||code.length>2048||state.length!==64)throw Error();
  const tx=await verify(getCookie(r,STATE),env,'oauth-state');
  if(tx.state!==state||typeof tx.verifier!=='string'||typeof tx.nonce!=='string')throw Error();
  const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code,client_id:env.GOOGLE_CLIENT_ID!,client_secret:env.GOOGLE_CLIENT_SECRET!,redirect_uri:GOOGLE_REDIRECT,grant_type:'authorization_code',code_verifier:tx.verifier})});
  if(!response.ok)throw Error();
  const data=await response.json() as {id_token?:string};
  if(typeof data.id_token!=='string')throw Error();
  const p=(await jwtVerify(data.id_token,googleKeys,{issuer:['https://accounts.google.com','accounts.google.com'],audience:env.GOOGLE_CLIENT_ID!,algorithms:['RS256'],requiredClaims:['exp','iat','sub','nonce']})).payload;
  if(p.nonce!==tx.nonce||!ownerMatches(p,env)||(p.azp!==undefined&&p.azp!==env.GOOGLE_CLIENT_ID))throw Error();
  const v=await sign({sub:p.sub,email:p.email,email_verified:true},env,'session',LIFE);
  const h=headers();h.set('Location',returnPath(String(tx.dest||'')));h.append('Set-Cookie',cookie(STATE,'',0));h.append('Set-Cookie',cookie(SESSION,v,LIFE));return new Response(null,{status:303,headers:h});
 }catch{const h=headers();h.set('Content-Type','text/plain; charset=utf-8');h.set('Set-Cookie',cookie(STATE,'',0));return new Response('Googleログインできませんでした。登録済みの本人アカウントでやり直してください。',{status:403,headers:h})}
}
