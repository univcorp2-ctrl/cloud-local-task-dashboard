import {authorize,jsonResponse,type AuthEnv} from '../_lib/auth';
import {cards,REPORT_KEY} from '../_lib/kanashin';
import {liveGet} from '../_lib/unified-properties';
interface Env extends AuthEnv {HIRO_DATA?:D1Database;TCC_STATE?:KVNamespace}
type Doc=Record<string,unknown>;
async function rows(db:D1Database,sql:string,a:unknown[]=[]){const r=await db.prepare(sql).bind(...a).all<Doc>();if(!r.success)throw Error('query_failed');return r.results??[]}
const select='SELECT favorite_key,source_id,source,label,selected,revision,updated_at FROM property_favorites';
const withRequest=`SELECT f.*, d.status AS document_request_status, d.note AS document_request_note
 FROM property_favorites f LEFT JOIN property_favorite_document_requests d ON d.favorite_key=f.favorite_key`;
export const onRequestGet:PagesFunction<Env>=async({request,env})=>{
 const a=await authorize(request,env);if(!a.ok)return jsonResponse({error:a.error},a.status);if(a.actor!=='owner')return jsonResponse({error:'owner_required'},403);
 if(!env.HIRO_DATA)return jsonResponse({error:'storage_unavailable'},503);
 try{return jsonResponse({rows:await rows(env.HIRO_DATA,withRequest+' ORDER BY f.selected DESC,f.updated_at DESC LIMIT 1000')})}catch{return jsonResponse({error:'read_failed'},503)}
};
export const onRequestPost:PagesFunction<Env>=async({request,env})=>{
 const a=await authorize(request,env);if(!a.ok)return jsonResponse({error:a.error},a.status);if(a.actor!=='owner')return jsonResponse({error:'owner_required'},403);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return jsonResponse({error:'origin_required'},403);
 if(!env.HIRO_DATA||!request.headers.get('Content-Type')?.startsWith('application/json'))return jsonResponse({error:'invalid_request'},400);
 try{
  const raw=await request.text();if(raw.length>2500)return jsonResponse({error:'too_large'},413);
  const b=JSON.parse(raw) as Doc,key=String(b.key??''),id=String(b.id??''),source=String(b.source??'');
  if(!key||key.length>256||!id||id.length>160||!['property','ranking','archive'].includes(source)||typeof b.selected!=='boolean'||!Number.isSafeInteger(b.expectedRevision)||Number(b.expectedRevision)<0)return jsonResponse({error:'invalid_favorite'},400);
  const old=(await rows(env.HIRO_DATA,select+' WHERE favorite_key=?',[key]))[0];
  if(b.legacyImport===true&&old)return jsonResponse({row:old});
  let label:string;
  if(source==='archive'){
   if(key!==id)return jsonResponse({error:'invalid_archive_key'},400);
   const html=await env.TCC_STATE?.get(REPORT_KEY);const card=html?cards(html).find(c=>c.id===id):null;
   if(!card)return jsonResponse({error:'unknown_archive_card'},404);label=card.name;
  }else{
   const r=await liveGet(env.HIRO_DATA,id,source);
   if(!r||r.canonical_id!==key)return jsonResponse({error:'identity_changed_reload'},409);
   label=String(r.name??id);
  }
  const expected=Number(b.expectedRevision),selected=b.selected?1:0;
  if(Number(old?.revision??0)!==expected)return jsonResponse({error:'revision_conflict',row:old??null},409);
  const db=env.HIRO_DATA;
  const write=db.prepare("INSERT INTO property_favorites(favorite_key,source_id,source,label,selected,revision) VALUES(?,?,?,?,?,1) ON CONFLICT(favorite_key) DO UPDATE SET source_id=excluded.source_id,source=excluded.source,label=excluded.label,selected=excluded.selected,revision=property_favorites.revision+1,updated_at=CURRENT_TIMESTAMP WHERE property_favorites.revision=?").bind(key,id,source,label.slice(0,250),selected,expected);
  const followUp=selected
   ? db.prepare(`INSERT INTO property_favorite_document_requests(favorite_key,source_id,source)
      SELECT favorite_key,source_id,source FROM property_favorites WHERE favorite_key=? AND selected=1 AND revision=?
      ON CONFLICT(favorite_key) DO UPDATE SET status='history_pending',note=NULL,source_id=excluded.source_id,
      source=excluded.source,updated_at=CURRENT_TIMESTAMP WHERE property_favorite_document_requests.status='cancelled'`).bind(key,expected+1)
   : db.prepare(`UPDATE property_favorite_document_requests SET status='cancelled',updated_at=CURRENT_TIMESTAMP
      WHERE favorite_key=? AND status='history_pending' AND EXISTS (
        SELECT 1 FROM property_favorites WHERE favorite_key=? AND selected=0 AND revision=?)`).bind(key,key,expected+1);
  if(b.legacyImport===true)await write.run();
  else if(!selected&&old?.selected===1){
   const archive=db.prepare(`INSERT INTO property_favorite_lifecycle(favorite_key,revision,state,checked_at,source_url,evidence)
    SELECT f.favorite_key,f.revision,'ended',strftime('%Y-%m-%dT%H:%M:%fZ','now'),COALESCE(p.source_url,''),'台帳で掲載終了・オーナーがお気に入り解除'
    FROM property_favorites f JOIN property_favorite_tracker t ON t.canonical_id=f.favorite_key
    LEFT JOIN properties p ON p.property_id=f.source_id
    WHERE f.favorite_key=? AND f.revision=? AND f.selected=1 AND t.inventory_status='ended'
    ON CONFLICT(favorite_key) DO UPDATE SET revision=excluded.revision,state='ended',checked_at=excluded.checked_at,
    evidence=excluded.evidence,source_url=COALESCE(NULLIF(excluded.source_url,''),property_favorite_lifecycle.source_url)
    WHERE property_favorite_lifecycle.state NOT IN ('ended','sold') OR property_favorite_lifecycle.revision<>excluded.revision`).bind(key,expected);
   try{await db.batch([archive,write,followUp]);}
   catch(e){if(!String(e).includes('no such table: property_favorite_lifecycle'))throw e;await db.batch([write,followUp]);}
  }else await db.batch([write,followUp]);
  const saved=(await rows(db,withRequest+' WHERE f.favorite_key=?',[key]))[0];
  if(!saved||saved.selected!==selected||Number(saved.revision)!==expected+1)return jsonResponse({error:'revision_conflict',row:saved??null},409);
  return jsonResponse({row:saved});
 }catch{return jsonResponse({error:'favorite_write_failed'},503)}
};
