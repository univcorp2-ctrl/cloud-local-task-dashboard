import {passwordLogin,type PasswordEnv} from '../_lib/password-owner';
import {ownerLoginTarget} from '../_lib/owner-login-target';
import {propertyLoginError,propertyLoginTarget} from '../_lib/property-login';

export const onRequestPost:PagesFunction<PasswordEnv>=async({request,env})=>{
 const type=request.headers.get('Content-Type')??'';
 if(!type.startsWith('application/x-www-form-urlencoded'))return passwordLogin(request,env);

 const url=new URL(request.url);
 const redirect=(location:string,headers=new Headers())=>{
  headers.set('Location',location);
  headers.set('Cache-Control','no-store');
  headers.delete('Content-Type');
  return new Response(null,{status:303,headers});
 };
 const failure=(target:string,error:unknown)=>{
  const destination=new URL(target,url.origin);
  destination.searchParams.set('login_error',propertyLoginError(error));
  return redirect(destination.pathname+destination.search);
 };
 const fallback=propertyLoginTarget(null);
 if(request.headers.get('Origin')!==url.origin)return failure(fallback,'origin_required');
 const raw=await request.text();
 if(raw.length>4096)return failure(fallback,'invalid_request');
 const form=new URLSearchParams(raw);
 const ownerTarget=ownerLoginTarget(form.get('returnTo'));
 const target=ownerTarget?.login??propertyLoginTarget(form.get('returnTo'));
 const headers=new Headers(request.headers);
 headers.set('Content-Type','application/json');
 headers.delete('Content-Length');
 const response=await passwordLogin(new Request(request.url,{
  method:'POST',headers,body:JSON.stringify({email:form.get('email'),password:form.get('password')}),
 }),env);
 if(response.ok)return redirect(ownerTarget?.dashboard??target,new Headers(response.headers));
 const data=await response.json() as {error?:unknown};
 return failure(target,data.error);
};
