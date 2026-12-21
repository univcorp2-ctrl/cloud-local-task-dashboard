const pages = new Set(['crm','background','overview','hub','discuss','progress','earn','cases','automation','development','my-tasks']);
export function ownerView(value:unknown):string {
 return typeof value==='string'&&pages.has(value)?value:'overview';
}
export function ownerLoginTarget(value:string|null):{login:string;dashboard:string}|null{
 if(!value||!value.startsWith('/api/owner-login?'))return null;
 try{
  const url=new URL(value,'https://dashboard.invalid');
  if(url.origin!=='https://dashboard.invalid'||url.pathname!=='/api/owner-login')return null;
  const view=ownerView(url.searchParams.get('view'));
  return {login:'/api/owner-login?view='+view,dashboard:'/#'+view};
 }catch{return null;}
}
