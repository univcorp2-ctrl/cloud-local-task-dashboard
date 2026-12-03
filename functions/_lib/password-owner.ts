/** Single-owner email/password sign-in with registered credentials and legacy Pages configuration.
 * No plaintext password, owner token or session key is returned or logged.
 */
import {SignJWT,jwtVerify} from 'jose';
export interface PasswordEnv {
 TCC_LOGIN_EMAIL?:string; GOOGLE_OWNER_EMAIL?:string; TCC_LOGIN_PASSWORD?:string; TCC_ACCESS_TOKEN?:string;
 TCC_STATE?:KVNamespace; HIRO_DATA?:D1Database;
}
const REG_KEY='tcc:owner:registration:v1';
const SESSION='__Host-tcc_password', ISS='tcc-email-owner', LIFE=365*86400;
const ATTEMPT_WINDOW=900;
const enc=new TextEncoder();
export const ownerEmail=(e:PasswordEnv)=>(e.TCC_LOGIN_EMAIL||e.GOOGLE_OWNER_EMAIL||'').trim().toLowerCase();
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
type RegisteredCredential={salt:string;verifier:string};
const hex=(a:Uint8Array)=>Array.from(a,x=>x.toString(16).padStart(2,'0')).join('');
const coreReady=(e:PasswordEnv)=>Boolean(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail(e))&&(e.TCC_ACCESS_TOKEN?.trim().length||0)>=24&&e.TCC_STATE);
async function registered(e:PasswordEnv):Promise<RegisteredCredential|null>{
 const current=await e.HIRO_DATA?.prepare('SELECT salt, verifier FROM owner_password_credentials WHERE email=?').bind(ownerEmail(e)).first<RegisteredCredential>();
 const legacy=current?null:await e.TCC_STATE?.get(REG_KEY);
 const v=current??(legacy?JSON.parse(legacy):null);
 if(!v)return null;
 if(!/^[a-f0-9]{32}$/.test(v.salt)||!/^[a-f0-9]{64}$/.test(v.verifier))throw new Error('invalid_registration_record');
 return v;
}
async function verifier(e:PasswordEnv,password:string,salt:string){
 const pepper=await crypto.subtle.importKey('raw',enc.encode(e.TCC_ACCESS_TOKEN!.trim()),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const input=await crypto.subtle.sign('HMAC',pepper,enc.encode('tcc-register-v1\x00'+ownerEmail(e)+'\x00'+password));
 const k=await crypto.subtle.importKey('raw',input,'PBKDF2',false,['deriveBits']);
 return hex(new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(salt),iterations:100000},k,256)));
}
async function registeredSessionKey(e:PasswordEnv,c:RegisteredCredential){
 const k=await crypto.subtle.importKey('raw',enc.encode(e.TCC_ACCESS_TOKEN!.trim()),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return new Uint8Array(await crypto.subtle.sign('HMAC',k,enc.encode('tcc-registered-session-v1\x00'+ownerEmail(e)+'\x00'+c.salt+'\x00'+c.verifier)));
}
export async function passwordLoginAvailable(e:PasswordEnv){
 if(passwordConfigured(e))return true;if(!coreReady(e))return false;
 try{return Boolean(await registered(e))}catch{return false}
}
async function sessionResponse(e:PasswordEnv,c?:RegisteredCredential){
 const now=Math.floor(Date.now()/1000);
 const v=await new SignJWT({}).setProtectedHeader({alg:'HS256',typ:'JWT'}).setIssuer(ISS).setAudience('owner').setSubject(ownerEmail(e)).setIssuedAt(now).setExpirationTime(now+LIFE).sign(c?await registeredSessionKey(e,c):await sessionKey(e));
 const out=response(200,null,{'Set-Cookie':cookie((c?'r.':'')+v,LIFE)});
 if(c)out.headers.append('Set-Cookie','tcc_owner=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax');
 return out;
}
const response=(status:number,error:string|null,extra:Record<string,string>={})=>new Response(JSON.stringify(error?{ok:false,error}:{ok:true}),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',...extra}});
export async function passwordSessionValid(r:Request,e:PasswordEnv){
 const v=getCookie(r);if(!v||!coreReady(e))return false;
 try{const isRegistered=v.startsWith('r.'),c=isRegistered?await registered(e):null;if(isRegistered?!c:!passwordConfigured(e))return false;
 const p=(await jwtVerify(isRegistered?v.slice(2):v,isRegistered?await registeredSessionKey(e,c!):await sessionKey(e),{issuer:ISS,audience:'owner',algorithms:['HS256'],requiredClaims:['exp','iat','sub']})).payload;return p.sub===ownerEmail(e)}catch{return false}
}
async function reserveLoginAttempt(e:PasswordEnv,bucket:string){
 if(e.HIRO_DATA){
  const reserved=await e.HIRO_DATA.prepare(`INSERT INTO owner_password_login_attempts(fingerprint,attempts,expires_at)
   VALUES (?,1,unixepoch()+?)
   ON CONFLICT(fingerprint) DO UPDATE SET
    attempts=CASE WHEN expires_at<=unixepoch() THEN 1 ELSE attempts+1 END,
    expires_at=CASE WHEN expires_at<=unixepoch() THEN excluded.expires_at ELSE expires_at END
   WHERE expires_at<=unixepoch() OR attempts<10
   RETURNING attempts`).bind(bucket,ATTEMPT_WINDOW).first<{attempts:number}>();
  return reserved!==null;
 }
 const attempts=Number(await e.TCC_STATE!.get(bucket)||'0');
 if(!Number.isSafeInteger(attempts)||attempts>=10)return false;
 await e.TCC_STATE!.put(bucket,String(attempts+1),{expirationTtl:ATTEMPT_WINDOW});
 return true;
}
async function clearLoginAttempts(e:PasswordEnv,bucket:string){
 // Authentication is already verified. A reset failure leaves the rate limit in place.
 try{
  if(e.HIRO_DATA)await e.HIRO_DATA.prepare('DELETE FROM owner_password_login_attempts WHERE fingerprint=?').bind(bucket).run();
  else await e.TCC_STATE!.delete(bucket);
 }catch{}
}
export async function passwordLogin(r:Request,e:PasswordEnv){
 const issues=passwordConfigurationIssues(e);
 if(issues.length&&!await passwordLoginAvailable(e)){console.warn('owner-login-config-check:'+issues.join(','));return response(503,'password_not_configured');}
 if(r.headers.get('Origin')!==new URL(r.url).origin)return response(403,'origin_required');
 if(!r.headers.get('Content-Type')?.startsWith('application/json'))return response(415,'json_required');
 const ip=r.headers.get('CF-Connecting-IP')||'unknown';
 const fp=Array.from(await digest(ip),x=>x.toString(16).padStart(2,'0')).join('');
 const bucket='tcc:password:attempt:v1:'+fp;
 try{
  if(!await reserveLoginAttempt(e,bucket))return response(429,'too_many_attempts',{'Retry-After':String(ATTEMPT_WINDOW)});
  let data:{email?:unknown;password?:unknown}={};
  try{const raw=await r.text();if(raw.length>1500)return response(400,'invalid_request');data=JSON.parse(raw)}catch{return response(400,'invalid_request')}
  const email=typeof data?.email==='string'?data.email.trim().toLowerCase():'', pass=typeof data?.password==='string'?data.password:'';
  if(email.length>254||pass.length>256)return response(403,'invalid_credentials');
  if(email!==ownerEmail(e))return response(403,'invalid_credentials');
  const validLegacy=passwordConfigured(e)&&await equal(pass,e.TCC_LOGIN_PASSWORD!);
  if(validLegacy){await clearLoginAttempts(e,bucket);return await sessionResponse(e)}
  const c=await registered(e);
  const validRegistered=Boolean(c&&await equal(await verifier(e,pass,c.salt),c.verifier));
  if(!validRegistered)return response(403,'invalid_credentials');
  await clearLoginAttempts(e,bucket);
  return await sessionResponse(e,c!);
 }catch{return response(503,'login_unavailable')}
}

type RegistrationProof=string|{challenge:string;digest:string};

// Caller must prove owner authorization or pass proof to consume in the write transaction.
export async function registerOwnerPassword(e:PasswordEnv,data:{email?:unknown;password?:unknown},proof?:RegistrationProof){
 const db=e.HIRO_DATA;
 if(!coreReady(e)||!db)return response(503,'registration_unavailable');
 const email=typeof data.email==='string'?data.email.trim().toLowerCase():'';
 const pass=typeof data.password==='string'?data.password:'';
 if(email!==ownerEmail(e))return response(403,'owner_email_required');
 if(pass.length<8||pass.length>256||!pass.trim())return response(400,'password_length');
 try{
  const salt=hex(crypto.getRandomValues(new Uint8Array(16)));
  const c={salt,verifier:await verifier(e,pass,salt)};
  const session=await sessionResponse(e,c);
  const upsert='ON CONFLICT(email) DO UPDATE SET salt=excluded.salt, verifier=excluded.verifier';
  if(typeof proof==='string'){
   const now=Math.floor(Date.now()/1000);
   const write=db.prepare(`INSERT INTO owner_password_credentials (email,salt,verifier)
    SELECT ?,?,? FROM owner_registration_invites WHERE token_hash=? AND expires_at>? ${upsert}`).bind(email,salt,c.verifier,proof,now);
   const consume=db.prepare('DELETE FROM owner_registration_invites WHERE token_hash=? AND expires_at>?').bind(proof,now);
   const [saved]=await db.batch([write,consume]);
   if(saved.meta.changes===0)return response(403,'invalid_or_expired_invite');
  }else if(proof){
   const now=Math.floor(Date.now()/1000);
   const match='email=? AND challenge=? AND digest=? AND expires_at>? AND attempts>0';
   const params=[email,proof.challenge,proof.digest,now];
   const write=db.prepare(`INSERT INTO owner_password_credentials (email,salt,verifier)
    SELECT ?,?,? FROM owner_registration_codes WHERE ${match} ${upsert}`).bind(email,salt,c.verifier,...params);
   const consume=db.prepare(`UPDATE owner_registration_codes SET attempts=0,digest='' WHERE ${match}`).bind(...params);
   const [saved]=await db.batch([write,consume]);
   if(saved.meta.changes===0)return response(403,'invalid_registration_code');
  }else{
   await db.prepare(`INSERT INTO owner_password_credentials (email,salt,verifier) VALUES (?,?,?) ${upsert}`).bind(email,salt,c.verifier).run();
  }
  return session;
 }catch{return response(503,'registration_unavailable')}
}
