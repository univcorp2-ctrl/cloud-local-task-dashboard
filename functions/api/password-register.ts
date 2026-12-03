import {authorize,jsonResponse,type AuthEnv} from '../_lib/auth';
import {registerOwnerPassword} from '../_lib/password-owner';
interface Env extends AuthEnv { HIRO_DATA?: D1Database }
export const onRequestPost:PagesFunction<Env>=async({request,env})=>{
 if(request.headers.get('Origin')!==new URL(request.url).origin)return jsonResponse({error:'origin_required'},403);
 const auth=await authorize(request,env);
 if(auth.ok&&auth.actor==='owner')return registerOwnerPassword(request,env);
 if(auth.ok||!env.HIRO_DATA)return jsonResponse({error:'owner_verification_required'},403);
 try{
  if(!request.headers.get('Content-Type')?.startsWith('application/json'))return jsonResponse({error:'json_required'},415);
  const raw=await request.clone().text();if(raw.length>1800)return jsonResponse({error:'invalid_request'},400);
  const {email,password,invite,action}=JSON.parse(raw);
  const owner=(env.TCC_LOGIN_EMAIL||env.GOOGLE_OWNER_EMAIL||'').trim().toLowerCase();
  if(typeof invite!=='string'||! /^[a-f0-9]{64}$/.test(invite)||!owner)return jsonResponse({error:'owner_verification_required'},403);
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(invite))),x=>x.toString(16).padStart(2,'0')).join('');
  if(action==='verify'){
   const found=await env.HIRO_DATA.prepare('SELECT 1 AS valid FROM owner_registration_invites WHERE token_hash=? AND expires_at>?').bind(hash,Math.floor(Date.now()/1000)).first();
   return found?jsonResponse({ok:true,email:owner},200):jsonResponse({error:'invalid_or_expired_invite'},403);
  }
  if(typeof email!=='string'||email.trim().toLowerCase()!==owner||typeof password!=='string'||password.length<8||password.length>256||!password.trim())return jsonResponse({error:'owner_verification_required'},403);
  const result=await env.HIRO_DATA.prepare('DELETE FROM owner_registration_invites WHERE token_hash=? AND expires_at>? RETURNING token_hash').bind(hash,Math.floor(Date.now()/1000)).first();
  if(!result)return jsonResponse({error:'invalid_or_expired_invite'},403);
  return registerOwnerPassword(new Request(request.url,{method:'POST',headers:request.headers,body:JSON.stringify({email,password})}),env);
 }catch{return jsonResponse({error:'registration_unavailable'},503)}
};