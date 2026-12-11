import { authorize, jsonResponse, type AuthEnv } from '../_lib/auth';
import { notionConfig, type NotionEnv } from '../_lib/notion';

interface Env extends AuthEnv, NotionEnv { NOTION_PIPELINE_DATA_SOURCE_ID?: string }
type Property = { title?: {plain_text:string}[]; rich_text?: {plain_text:string}[]; select?: {name:string} | null; date?: {start:string} | null; url?: string | null };
type Page = {id:string; url:string; last_edited_time:string; properties:Record<string,Property>};
const textOf=(p:Page,k:string)=>(p.properties[k]?.title??p.properties[k]?.rich_text??[]).map(x=>x.plain_text).join('');
const prefix='不動産｜賃貸募集・客付け｜';

export const onRequestGet:PagesFunction<Env>=async({request,env})=>{
  const auth=await authorize(request,env);
  if(!auth.ok) return jsonResponse({error:auth.error},auth.status);
  if(auth.actor!=='owner') return jsonResponse({error:'owner_token_required'},403);
  let token:string;
  try{token=notionConfig(env).token}catch{return jsonResponse({error:'notion_not_configured'},503)}
  const source=env.NOTION_PIPELINE_DATA_SOURCE_ID??'8809b4a7-383a-4ae7-90ce-722a9a6d6a0e';
  if(!/^[a-f0-9-]{32,36}$/i.test(source)) return jsonResponse({error:'invalid_source'},503);
  try {
    const r=await fetch('https://api.notion.com/v1/data_sources/'+source+'/query',{
      method:'POST', headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Notion-Version':'2025-09-03'},
      body:JSON.stringify({page_size:50,filter:{property:'ストリーム',title:{starts_with:prefix}},sorts:[{timestamp:'last_edited_time',direction:'descending'}]})
    });
    if(!r.ok) return jsonResponse({error:'rental_source_unavailable'},502);
    const j=await r.json() as {results?:Page[];has_more?:boolean};
    const items=(j.results??[]).filter(p=>textOf(p,'ストリーム').startsWith(prefix)).map(p=>({
      id:p.id,title:textOf(p,'ストリーム').slice(prefix.length),url:p.url,
      status:p.properties['段階']?.select?.name??'未記録',owner:textOf(p,'実行AI'),next:textOf(p,'次の一手'),
      nextAt:p.properties['次の一手の期日']?.date?.start??null,reason:textOf(p,'課題'),
      latest:textOf(p,'今回やったこと'),updatedAt:p.last_edited_time,
      evidenceUrl:p.properties['証拠URL']?.url??null,relatedUrl:p.properties['実行ログURL']?.url??null,
    }));
    return jsonResponse({items,hasMore:j.has_more===true});
  } catch {return jsonResponse({error:'rental_source_unreachable'},502);}
};
