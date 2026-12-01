/** Single-owner email/password sign-in. Password is configured only as a Pages encrypted secret.
 * No plaintext password, owner token or session key is returned or logged.
 */
import {SignJWT,jwtVerify} from 'jose';
export interface PasswordEnv {
 TCC_LOGIN_EMAIL?:string; GOOGLE_OWNER_EMAIL?:string; TCC_LOGIN_PASSWORD?:string; TCC_ACCESS_TOKEN?:string;
 TCC_STATE?:KVNamespace;
}
const SESSION='__Host-tcc_password', ISS='tcc-email-owner', LIFE=30*86400;
const enc=new TextEncoder();
const ownerEmail=(e:PasswordEnv)=>(e.TCC_LOGIN_EMAIL||e.GOOGLE_OWNER_EMAIL||'').trim().toLowerCase();
export function passwordConfigurationIssues(e:PasswordEnv):string[]{
 const issues:string[]=[];
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail(e)))issues.push('owner_email_invalid_or_missing');
 if(!(e.TCC_LOGIN_PASSWORD?.trim().length))issues.push('password_empty_or_missing');
 if((e.TCC_LOGIN_PASSWORD?.length||0)>256)issues.push('password_exceeds_maximum');
 if((e.TCC_ACCESS_TOKEN?.trim().length||0)<24)issues.push('owner_signing_key_invalid_or_missing');
 if(!e.TCC_STATE)issues.push('session_storage_missing');
 return issues;
}
export function passwordConfigured(e:PasswordEnv){return passwordConfigurationIssues(e).length===0}
const cookie=(value:string,age:number)=>SESSION+'='+value+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Lax';
export const clearPasswordSession=()=>cookie('',0);
const getCookie=(r:Request)=> (r.headers.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(SESSION+'='))?.slice(SESSION.length+1)||'';
async function sessionKey(e:PasswordEnv){const k=await crypto.subtle.importKey('raw',enc.encode(e.TCC_ACCESS_TOKEN!.trim()),{name:'HMAC',hash:'SHA-256'},false,['sign']);return new Uint8Array(await crypto.subtle.sign('HMAC',k,enc.encode('tcc-email-session-v1\x00'+ownerEmail(e)+'\x00'+e.TCC_LOGIN_PASSWORD)))}
async function digest(s:string){return new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s)))}
async function equal(a:string,b:string){const x=await digest(a),y=await digest(b);let d=0;for(let i=0;i<x.length;i++)d|=x[i]^y[i];return d===0}
const response=(status:number,error:string|null,extra:Record<string,string>={})=>new Response(JSON.stringify(error?{ok:false,error}:{ok:true}),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',...extra}});
export async function passwordSessionValid(r:Request,e:PasswordEnv){
 if(!passwordConfigured(e))return false;
 try{const v=getCookie(r);if(!v)return false;const p=(await jwtVerify(v,await sessionKey(e),{issuer:ISS,audience:'owner',algorithms:['HS256'],requiredClaims:['exp','iat','sub']})).payload;return p.sub===ownerEmail(e)}catch{return false}
}
export async function passwordLogin(r:Request,e:PasswordEnv){
 const issues=passwordConfigurationIssues(e);
 if(issues.length){console.warn('owner-login-config-check:'+issues.join(','));return response(503,'password_not_configured');}
 if(r.headers.get('Origin')!==new URL(r.url).origin)return response(403,'origin_required');
 if(!r.headers.get('Content-Type')?.startsWith('application/json'))return response(415,'json_required');
 const ip=r.headers.get('CF-Connecting-IP')||'unknown';
 const fp=Array.from(await digest(ip),x=>x.toString(16).padStart(2,'0')).join('');
 const bucket='tcc:password:attempt:v1:'+fp;
 try{
  const kv=e.TCC_STATE!;const attempts=Number(await kv.get(bucket)||'0');
  if(!Number.isSafeInteger(attempts)||attempts>=10)return response(429,'too_many_attempts',{'Retry-After':'900'});
  // KV is best-effort per-IP throttling, not an atomic global limit.
  await kv.put(bucket,String(attempts+1),{expirationTtl:900});
  let data:{email?:unknown;password?:unknown}={};
  try{const raw=await r.text();if(raw.length>1500)return response(400,'invalid_request');data=JSON.parse(raw)}catch{return response(400,'invalid_request')}
  const email=typeof data?.email==='string'?data.email.trim().toLowerCase():'', pass=typeof data?.password==='string'?data.password:'';
  if(email.length>254||pass.length>256)return response(403,'invalid_credentials');
  const valid=await equal(pass,e.TCC_LOGIN_PASSWORD!);
  if(!valid||email!==ownerEmail(e))return response(403,'invalid_credentials');
  const v=await new SignJWT({}).setProtectedHeader({alg:'HS256',typ:'JWT'}).setIssuer(ISS).setAudience('owner').setSubject(ownerEmail(e)).setIssuedAt().setExpirationTime(Math.floor(Date.now()/1000)+LIFE).sign(await sessionKey(e));
  await kv.delete(bucket);
  return response(200,null,{'Set-Cookie':cookie(v,LIFE)});
 }catch{return response(503,'login_unavailable')}
}
