import {marketPriceSample,marketVolumes} from './market-window';
type D=Record<string,unknown>;
const str=(x:unknown)=>typeof x==='string'?x.trim():'';
const positive=(x:unknown)=>typeof x==='number'&&Number.isFinite(x)&&x>0?x:null;
export function category(g:unknown){
 const s=str(g);
 if(/古家付土地|古家付き土地|連棟|再建築不可/.test(s))return '';
 if(/^(?:戸建て?|中古戸建て?|新築戸建て?|HOUSE_RESIDENTIAL|HOUSE_INVESTMENT)$/.test(s))return 'house';
 if(/^(?:土地|LAND_NORMAL)$/.test(s))return 'land';
 if(/^(?:一棟アパート|中古アパート|新築アパート|アパート)$/.test(s))return 'apartment';
 if(/^(?:一棟マンション)$/.test(s))return 'building';
 if(/^(?:一棟ビル|ビル)$/.test(s))return 'office';
 if(/^(?:ホテル|旅館|宿泊施設|簡易宿所)$/.test(s))return 'lodging';
 if(/^(?:区分店舗・事務所|区分店舗|区分事務所)$/.test(s))return 'unitcommercial';
 if(/^(?:区分マンション|マンション\(区分\)|CONDOMINIUM_MANSION_RESIDENTIAL|CONDOMINIUM_MANSION_INVESTMENT|区分)$/.test(s))return 'condo';
 return '';
}
const aliases:Record<string,string[]>={house:['戸建','戸建て','中古戸建','中古戸建て','新築戸建','新築戸建て','HOUSE_RESIDENTIAL','HOUSE_INVESTMENT'],land:['土地','LAND_NORMAL'],apartment:['一棟アパート','中古アパート','新築アパート','アパート'],building:['一棟マンション'],office:['一棟ビル','ビル'],lodging:['ホテル','旅館','宿泊施設','簡易宿所'],unitcommercial:['区分店舗・事務所','区分店舗','区分事務所'],condo:['区分マンション','マンション(区分)','区分','CONDOMINIUM_MANSION_RESIDENTIAL','CONDOMINIUM_MANSION_INVESTMENT']};
const sold:Record<string,string>={house:'house',land:'land',apartment:'all_other',building:'all_other',office:'all_other',lodging:'all_other',unitcommercial:'some_other',condo:'mansion'};
export function marketTarget(r:D){
 const pref=str(r.pref),city=str(r.city),genre=category(r.genre??r.kind);
 return {pref,city,town:str(r.town),genre,land:positive(r.land_m2),building:positive(r.building_m2),built:positive(r.built_year),id:str(r.property_id??r.id),url:str(r.source_url)};
}
function url(x:unknown){try{const u=new URL(str(x));return u.protocol==='https:'&&!u.username&&!u.password&&!['mail.google.com','drive.google.com','docs.google.com','app.notion.com'].includes(u.hostname)&&!/(?:^|\/)(?:search|message|inbox|request|login)(?:\/|$)/i.test(u.pathname)&&u.pathname!=='/'?u.href:''}catch{return ''}}
function sample(rows:D[],t:ReturnType<typeof marketTarget>,kind:'listing'|'sold'){
 const seen=new Set<string>();const out:D[]=[];
 for(const r of rows){
  const link=url(r.source_url),id=str(r.record_id),key=kind==='listing'?(link||id):id;
  if(!key||seen.has(key)||id===t.id||(t.url&&link===t.url))continue;
  seen.add(key);const p=positive(r.price_man),land=positive(r.land_m2),building=positive(r.building_m2);
  if(!p)continue;
  const basis=['condo','unitcommercial'].includes(t.genre)?building:land;
  out.push({id,source:r.source,source_url:link||null,genre:r.genre,name:r.name??null,city:r.city,town:r.town,station:r.station,walk_min:r.walk_min,built_year:r.built_year,structure:r.structure,price_man:p,gross_yield:positive(r.gross_yield),land_m2:land,building_m2:building,unit_man_tsubo:basis?Math.round(p/basis*3.305785*10)/10:null,unit_basis:['condo','unitcommercial'].includes(t.genre)?'建物面積':'土地面積',event_date:r.event_date??null});
  if(out.length===10)break;
 }
 return out;
}
export async function queryMarketComps(db:D1Database,row:D){
 let t=marketTarget(row);
 // Match only an explicit address prefix against existing prefecture/city values. Never infer from the name.
 const addr=str(row.address).normalize('NFKC'),pref=t.pref||addr.match(/^(?:北海道|東京都|大阪府|京都府|[一-龯]{2,3}県)/)?.[0]||'';
 if(pref&&!t.city&&addr.startsWith(pref)){
  const q=await db.prepare("SELECT DISTINCT city FROM properties WHERE pref=? AND city IS NOT NULL AND city<>'' AND substr(?,1,length(city))=city ORDER BY length(city) DESC LIMIT 2").bind(pref,addr.slice(pref.length)).all<D>();
  if(q.success&&q.results?.length)t={...t,pref,city:str(q.results[0].city)};
 }
 if(!t.pref||!t.city||!t.genre)return {status:'insufficient_target',target:t,listing:[],sold:[],note:'所在地または物件種別が未確定。別エリア・別種別の事例を代用しません。'};
 const g=aliases[t.genre],sc=sold[t.genre],size=['condo','unitcommercial'].includes(t.genre)?t.building:t.land,area=['condo','unitcommercial'].includes(t.genre)?'building_m2':'land_m2';
 const order="CASE WHEN town=? AND ?<>'' THEN 0 ELSE 1 END,CASE WHEN ? IS NOT NULL AND "+area+">0 THEN abs("+area+"-?)/? ELSE 999 END,CASE WHEN ? IS NOT NULL AND built_year>0 THEN abs(built_year-?) ELSE 999 END,event_date DESC,record_id";
 const sortArgs=[t.town,t.town,size,size,size,t.built,t.built];
 const listSql="SELECT property_id AS record_id,name,source,source_url,genre,city,town,station,walk_min,built_year,structure,price_man,gross_yield,land_m2,building_m2,last_seen AS event_date FROM properties WHERE status='active' AND pref=? AND city=? AND genre IN ("+g.map(()=>'?').join(',')+") AND price_man>0 AND property_id<>? AND (?='' OR COALESCE(source_url,'')<>?) ORDER BY "+order+" LIMIT 100";
 const soldSql="SELECT comp_id AS record_id,source,source_url,genre,city,town,station,walk_min,built_year,structure,price_man,gross_yield,land_m2,building_m2,deal_date AS event_date FROM comps WHERE kind='sold' AND pref=? AND city=? AND genre=? AND price_man>0 ORDER BY "+order+" LIMIT 100";
 const run=async(sql:string,args:unknown[])=>{const res=await db.prepare(sql).bind(...args).all<D>();if(!res.success)throw Error('market_query_failed');return res.results??[]};
 const [a,b,market]=await Promise.all([run(listSql,[t.pref,t.city,...g,t.id,t.url,t.url,...sortArgs]),run(soldSql,[t.pref,t.city,sc,...sortArgs]),marketVolumes(db,t,g,sc).catch(()=>null)]);
 const listing=sample(a,t,'listing'),closed=sample(b,t,'sold');
 return {status:'ok',target:t,listing,sold:closed,market,price_samples:{listing:marketPriceSample(listing),sold:marketPriceSample(closed)},listing_sample:a.length,sold_sample:b.length,sold_category:sc,sold_broad:sc==='all_other'||sc==='some_other',note:'同一市区町村・種別を基本に町名、面積、築年で近い順。最大10件ずつ。売出はDB上のactiveで現況保証なし。成約の一棟その他・区分その他は用途混在の参考事例。坪単価は物件総額÷面積で土地単体の地価ではありません。'};
}
