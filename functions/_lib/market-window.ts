type Row=Record<string,unknown>;
const DAY=86_400_000;
export const MARKET_DAYS=90;
export function marketWindow(asOf=new Date()){
 const jst=new Date(asOf.getTime()+9*3_600_000);
 return {from:new Date(jst.getTime()-(MARKET_DAYS-1)*DAY).toISOString().slice(0,10),through:jst.toISOString().slice(0,10),days:MARKET_DAYS};
}
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
function quantile(a:number[],p:number){
 const i=(a.length-1)*p,l=Math.floor(i),h=Math.ceil(i);
 return a.length?Math.round((a[l]+(a[h]-a[l])*(i-l))*100)/100:null;
}
export function marketPriceSample(rows:Row[]){
 const a=rows.map(r=>r.unit_man_tsubo).filter(finite).sort((l,r)=>l-r);
 return {n:a.length,p25:quantile(a,.25),median:quantile(a,.5),p75:quantile(a,.75)};
}
export function estimateDemand(sold:number|null,unknownEnded:number|null,sharedCoverage:boolean){
 return sharedCoverage&&finite(sold)&&finite(unknownEnded)&&sold>=0&&unknownEnded>=0?sold+.5*unknownEnded:null;
}
export async function marketVolumes(db:D1Database,t:{pref:string;city:string;town:string},aliases:string[],soldGenre:string,asOf=new Date()){
 const w=marketWindow(asOf),scope=t.town?'町名一致':'市区町村一致',geo=[t.pref,t.city,t.town,t.town];
 const run=async(q:string,args:unknown[])=>{const r=await db.prepare(q).bind(...args).all<Row>();if(!r.success)throw Error('market_window_failed');return r.results?.[0]??{}};
 // Treat exact URL repeats as one observed advertisement. Do not use a fuzzy address
 // or match_key to collapse different parcels. Listing age ends at last observation,
 // not at today's date; otherwise a stale active row artificially adds elapsed days.
 const listingSql=`WITH window(from_day,to_day) AS (VALUES (?,?)),
 candidates AS (
   SELECT property_id,source,status,listed_date,first_seen,last_seen,
     row_number() OVER (PARTITION BY CASE WHEN trim(COALESCE(source_url,''))<>'' THEN 'url:'||source_url ELSE 'id:'||property_id END
       ORDER BY last_seen DESC, property_id) AS k
   FROM properties WHERE pref=? AND city=? AND (?='' OR town=?) AND genre IN (${aliases.map(()=>'?').join(',')})
 ),
 age AS (
   SELECT source,status,date(listed_date) published,date(first_seen) observed,date(last_seen) last_day,
     CASE WHEN date(listed_date)<=date(last_seen) THEN CAST(julianday(date(last_seen))-julianday(date(listed_date)) AS INTEGER) END known_days,
     CASE WHEN date(first_seen)<=date(last_seen) THEN CAST(julianday(date(last_seen))-julianday(date(first_seen)) AS INTEGER) END seen_days
   FROM candidates WHERE k=1
 )
 SELECT count(*) observed_ads,group_concat(DISTINCT source) data_sources,
   SUM(CASE WHEN status='active' AND last_day BETWEEN from_day AND to_day THEN 1 ELSE 0 END) active_seen,
   SUM(CASE WHEN published BETWEEN from_day AND to_day THEN 1 ELSE 0 END) published_new,
   SUM(CASE WHEN published IS NULL AND observed BETWEEN from_day AND to_day THEN 1 ELSE 0 END) first_observed_no_publish_date,
   SUM(CASE WHEN status='ended' AND last_day BETWEEN from_day AND to_day THEN 1 ELSE 0 END) ended_observed,
   AVG(CASE WHEN status='active' AND last_day BETWEEN from_day AND to_day THEN known_days END) initial_date_mean,
   COUNT(CASE WHEN status='active' AND last_day BETWEEN from_day AND to_day THEN known_days END) initial_date_n,
   COUNT(CASE WHEN status='active' AND last_day BETWEEN from_day AND to_day AND known_days>=90 THEN 1 END) known_over_90,
   AVG(CASE WHEN status='active' AND last_day BETWEEN from_day AND to_day AND known_days IS NULL THEN seen_days END) observed_lower_mean,
   COUNT(CASE WHEN status='active' AND last_day BETWEEN from_day AND to_day AND known_days IS NULL THEN seen_days END) observed_lower_n,
   COUNT(CASE WHEN status='active' AND last_day BETWEEN from_day AND to_day AND known_days IS NULL AND seen_days>=90 THEN 1 END) observed_over_90,
   MAX(last_day) latest_observed
 FROM age CROSS JOIN window`;
 const soldSql=`SELECT count(DISTINCT comp_id) confirmed, MIN(date(deal_date)) first_sale,MAX(date(deal_date)) latest_sale,
 (SELECT MAX(date(deal_date)) FROM comps WHERE source='reins' AND kind='sold' AND pref=? AND city=? AND genre=?) latest_city_sale
 FROM comps WHERE source='reins' AND kind='sold' AND pref=? AND city=? AND (?='' OR town=?) AND genre=?
 AND date(deal_date) BETWEEN ? AND ?`;
 const [l,s]=await Promise.all([run(listingSql,[w.from,w.through,...geo,...aliases]),run(soldSql,[t.pref,t.city,soldGenre,...geo,soldGenre,w.from,w.through])]);
 const round=(v:unknown)=>finite(v)?Math.round(v*10)/10:null;
 const salesAvailable=!!s.latest_city_sale&&String(s.latest_city_sale)>=w.from;
 const sold=t.town&&s.confirmed===0?null:salesAvailable&&finite(s.confirmed)?s.confirmed:null;
 const supplyAvailable=finite(l.observed_ads)&&l.observed_ads>0&&!!l.latest_observed&&String(l.latest_observed)>=w.from;
 // This schema records the last snapshot, not a verified termination event, and
 // cannot crosswalk all listings to all REINS closings. Expose observed endings
 // separately; never assume they represent independent, dated unsold exits.
 return {window:w,scope,supply:{active_seen:supplyAvailable?l.active_seen:null,published_new:supplyAvailable?l.published_new:null,first_observed_no_publish_date:supplyAvailable?l.first_observed_no_publish_date:null,observed_ads:l.observed_ads??0,sources:l.data_sources??null,latest_observed:l.latest_observed??null},
  demand:{confirmed_sold:sold,latest_city_sale:s.latest_city_sale??null,first_sale:s.first_sale??null,latest_sale:s.latest_sale??null,ended_observed:supplyAvailable?l.ended_observed:null,ended_unconfirmed:null,estimated:estimateDemand(sold,null,false),shared_coverage:false},
  duration:{initial_date_mean_days:round(l.initial_date_mean),initial_date_n:l.initial_date_n??0,observed_lower_mean_days:round(l.observed_lower_mean),observed_lower_n:l.observed_lower_n??0,known_over_90:supplyAvailable?l.known_over_90:null,observed_over_90:supplyAvailable?l.observed_over_90:null}};
}
