import {areaOf} from './property-filters';
import {renderInvestmentScenario,investmentScenarioScript,investmentScenarioStyle} from './investment-scenario';
import {directRef} from '../api/property-evidence';

export type TrackerSignal='green'|'yellow'|'red';
export type GripStatus='gripped'|'checking'|'ungripped'|'closed'|'unverified';
export type InventoryStatus='available'|'negotiating'|'under_offer'|'ended'|'unknown';
export type DocStatus='not_sent'|'email_sent'|'form_sent'|'received'|'hold'|'pending';
export type OfferStatus='none'|'owner_requested'|'sent'|'negotiating'|'accepted'|'rejected'|'withdrawn';

export interface TrackerItem{
 canonical_id:string;
 favorite_revision:number|null;
 favorite_source_id:string;
 favorite_source:string;
 contact_role:string;
 contact_person:string;
 drawing_url:string;
 source_id:string;
 source:string;
 label:string;
 area:string;
 address:string;
 station:string;
 walk_min:number|null;
 price_man:number|null;
 gross_yield:number|null;
 built_year:number|null;
 structure:string;
 genre:string;
 score:number|null;
 source_url:string;
 notion_page:string;
 notion_board_url:string;
 motozuke_company:string;
 motozuke_phone:string;
 motozuke_email:string;
 signal:TrackerSignal;
 grip_status:GripStatus;
 inventory_status:InventoryStatus;
 doc_status:DocStatus;
 offer_status:OfferStatus;
 offer_price_man:number|null;
 seller_floor_man:number|null;
 price_negotiation_note:string;
 rival_offers_count:number|null;
 rival_offers_note:string;
 deadline_at:string;
 deadline_note:string;
 auto_email_status:string;
 auto_email_to:string;
 auto_email_sent_at:string;
 last_mail_summary:string;
 last_mail_at:string;
 latest_email_url:string;
 latest_email_result:string;
 closure:string;
 observed_at:string;
 observed_price_man:number|null;
 land_m2:number|null;
 building_m2:number|null;
 spec_audit:string;
 contact_url:string;
 archived:boolean;
 grip_evidence:GripEvidence;
 updated_by:string;
 updated_at:string;
}

type Doc=Record<string,unknown>;

const VALID_SIGNALS=new Set(['green','yellow','red']);
const VALID_GRIP=new Set(['gripped','checking','ungripped','closed','unverified']);
const VALID_INV=new Set(['available','negotiating','under_offer','ended','unknown']);
const VALID_DOC=new Set(['not_sent','email_sent','form_sent','received','hold','pending']);
const VALID_OFFER=new Set(['none','owner_requested','sent','negotiating','accepted','rejected','withdrawn']);

const esc=(x:unknown)=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const str=(v:unknown)=>v==null?'':String(v).trim();
const num=(v:unknown)=>{const n=typeof v==='number'?v:Number(v);return v!=null&&v!==''&&Number.isFinite(n)?n:null};
const parseJson=(v:unknown):Doc=>{
 if(v&&typeof v==='object'&&!Array.isArray(v))return v as Doc;
 if(typeof v==='string'&&v.trim()){try{const o=JSON.parse(v);return o&&typeof o==='object'&&!Array.isArray(o)?o as Doc:{}}catch{return {}}}
 return {};
};
const safeHref=(u:string)=>{try{const p=new URL(u);return p.protocol==='https:'&&!p.username&&!p.password?p.href:''}catch{return ''}};

export type GripEvidence={stage:'unverified'|'sent'|'received'|'not_first'|'first'; sent:string; received:string; rank:string};
export function verifyGrip(raw:unknown):GripEvidence{
 let list:Doc[]=[];
 try{const x=typeof raw==='string'?JSON.parse(raw):raw;if(Array.isArray(x))list=x;}catch{/* missing evidence */}
 const e=list.flatMap(x=>{
  if(!x||typeof x!=='object')return [];
  const url=directRef({thread_ref:x.ref}),at=Date.parse(str(x.at));
  return url.startsWith('https://mail.google.com/')&&Number.isFinite(at)?[{url,at,result:str(x.result),direction:str(x.direction)}]:[];
 }).sort((a,b)=>b.at-a.at);
 const sent=e.find(x=>x.result==='buy_offer_pdf_sent'&&['out','outbound','sent'].includes(x.direction));
 const result:GripEvidence={stage:'unverified',sent:sent?.url??'',received:'',rank:''};
 if(!sent)return result;
 result.stage='sent';
 const subsequent=e.filter(x=>x.at>sent.at&&['in','inbound','received','reply'].includes(x.direction));
 const receipt=subsequent.find(x=>['buy_offer_received','buy_offer_received_first'].includes(x.result));
 if(!receipt)return result;
 result.stage='received';result.received=receipt.url;
 const rank=subsequent.find(x=>x.at>=receipt.at&&['buy_offer_rank_first','buy_offer_received_first','buy_offer_rank_not_first','buy_offer_rank_unknown'].includes(x.result));
 if(rank?.result==='buy_offer_rank_not_first'){result.stage='not_first';result.rank=rank.url;}
 if(rank&&['buy_offer_rank_first','buy_offer_received_first'].includes(rank.result)){result.stage='first';result.rank=rank.url;}
 return result;
}
export function computeAutoSignal(item:{
 inventory_status:InventoryStatus;
 grip_status:GripStatus;
 doc_status:DocStatus;
 offer_status:OfferStatus;
 rival_offers_count:number|null;
 deadline_at:string;
 verifiedFirst?:boolean;
}):TrackerSignal{
 if(item.inventory_status==='ended'||item.grip_status==='closed'||item.offer_status==='rejected')return 'red';
 if(item.deadline_at){
  const t=Date.parse(item.deadline_at);
  if(Number.isFinite(t)&&(t-Date.now())<=48*3600*1000)return 'red';
 }
 if(item.rival_offers_count!==null&&item.rival_offers_count>=2)return 'red';
 if(item.verifiedFirst&&item.grip_status==='gripped')return 'green';
 if(item.grip_status==='ungripped'&&(item.doc_status==='not_sent'||item.doc_status==='hold'))return 'red';
 return 'yellow';
}

function mapDocStatus(rawDoc:string,trackerDoc:string):DocStatus{
 if(VALID_DOC.has(trackerDoc))return trackerDoc as DocStatus;
 const d=rawDoc.toLowerCase();
 if(['received','docs_received','受領済','資料受領済'].includes(d))return 'received';
 if(['sent','email_sent','送信済'].includes(d))return 'email_sent';
 if(['form_sent','フォーム送信済'].includes(d))return 'form_sent';
 if(['history_found'].includes(d))return 'email_sent';
 if(['hold'].includes(d))return 'hold';
 return 'not_sent';
}

function mapOfferStatus(rawOffer:string,trackerOffer:string):OfferStatus{
 if(VALID_OFFER.has(trackerOffer)&&trackerOffer!=='none')return trackerOffer as OfferStatus;
 if(VALID_OFFER.has(rawOffer))return rawOffer as OfferStatus;
 if(rawOffer==='preflight_ready')return 'owner_requested';
 return 'none';
}

export async function listTrackerItems(db:D1Database,opts:{signal?:string;area?:string;hideEnded?:boolean;sort?:string;limit?:number;view?:'active'|'closed';endedOnly?:boolean;all?:boolean}={}):Promise<TrackerItem[]>{
 const limit=Math.max(1,Math.min(200,Math.trunc(opts.limit??150)||150));
 const history=opts.view==='closed'||opts.endedOnly===true;
 const scoped=Boolean(opts.view);
 const sql=`
  WITH targets AS (
    SELECT f.favorite_key AS canonical_id, f.source_id, f.source, f.label, f.updated_at AS fav_at
    FROM property_favorites f WHERE f.selected=1 ${history?'OR f.favorite_key IN (SELECT favorite_key FROM property_favorite_lifecycle WHERE state IN (\'sold\',\'ended\'))':''}
    UNION
    SELECT o.canonical_id, o.source_id, o.source, o.label, o.updated_at AS fav_at
    FROM property_purchase_offers o WHERE o.status NOT IN ('withdrawn')
    UNION
    SELECT t.canonical_id, t.source_id, 'property' AS source, t.label, t.updated_at AS fav_at
    FROM property_favorite_tracker t
  ),
  dedup AS (
    SELECT canonical_id, MAX(source_id) AS source_id, MAX(source) AS source, MAX(label) AS label, MAX(fav_at) AS fav_at
    FROM targets GROUP BY canonical_id
  )
  SELECT d.canonical_id, d.source_id, d.source, d.label, d.fav_at,f.selected AS fav_selected,
         archive.reason AS archive_reason,archive.observed_at AS archive_at,
         lc.state AS lc_state,lc.checked_at AS lc_at,lc.source_url AS lc_url,lc.price_man AS lc_price,lc.specs_json AS lc_specs,
         lc.company AS lc_company,lc.person AS lc_person,lc.phone AS lc_phone,lc.email AS lc_email,
         rr.raw_json AS reins_raw,rr.source_url AS reins_url,
         (SELECT json_group_array(json_object('result',ge.result,'direction',ge.direction,'ref',ge.thread_ref,'at',ge.at))
          FROM (SELECT gl.result,gl.direction,gl.thread_ref,COALESCE(NULLIF(gl.event_at,''),NULLIF(gl.sent_at,'')) AS at
           FROM send_log gl WHERE gl.evidence_kind='gmail_message_read'
            AND gl.result IN ('buy_offer_pdf_sent','buy_offer_received','buy_offer_received_first','buy_offer_rank_first','buy_offer_rank_not_first','buy_offer_rank_unknown')
            AND (gl.source_url=p.source_url OR gl.source_url IN (
              SELECT vi.source_url FROM v_property_identity vi WHERE vi.canonical_id=d.canonical_id
               AND vi.retired_alias=0 AND vi.identity_state IN ('exact_ad','confirmed_target')))
           ORDER BY julianday(COALESCE(NULLIF(gl.event_at,''),NULLIF(gl.sent_at,''))) DESC,gl.rowid DESC LIMIT 40) ge) AS grip_evidence_json,
         m.result AS mail_result,m.thread_ref AS mail_ref,COALESCE(NULLIF(m.event_at,''),NULLIF(m.sent_at,'')) AS mail_at,
         CASE WHEN f.selected=1 THEN f.revision END AS fav_revision, f.source_id AS fav_source_id, f.source AS fav_source,
         dr.status AS doc_req_status, dr.note AS doc_req_note,
         q.status AS relay_status, q.motozuke_json, q.notion_board_url AS relay_board_url,
         o.status AS offer_tbl_status, o.offer_price_man AS offer_tbl_price, o.financing AS offer_financing, o.conditions AS offer_conditions, o.notion_board_url AS offer_board_url, o.relay_note AS offer_note,
         t.signal AS t_signal, t.grip_status AS t_grip, t.inventory_status AS t_inv, t.doc_status AS t_doc,
         t.offer_status AS t_offer, t.offer_price_man AS t_offer_price, t.seller_floor_man AS t_floor,
         t.price_negotiation_note AS t_price_note, t.rival_offers_count AS t_rivals, t.rival_offers_note AS t_rivals_note,
         t.deadline_at AS t_deadline, t.deadline_note AS t_deadline_note,
         t.auto_email_status AS t_email_status, t.auto_email_to AS t_email_to, t.auto_email_sent_at AS t_email_sent_at,
         t.last_mail_summary AS t_mail_summary, t.last_mail_at AS t_mail_at,
         t.updated_by AS t_updated_by, t.updated_at AS t_updated_at,
         p.name AS p_name, p.address AS p_address, p.pref AS p_pref, p.station AS p_station,p.land_m2 AS p_land,p.building_m2 AS p_building,
         p.walk_min AS p_walk, p.price_man AS p_price, p.gross_yield AS p_yield,
         p.built_year AS p_built, p.structure AS p_structure, p.genre AS p_genre,
         p.status AS p_status, p.source_url AS p_url, p.notion_page AS p_notion, p.raw_json AS p_raw,
         COALESCE(
           CASE WHEN json_valid(p.raw_json) AND typeof(json_extract(p.raw_json,'$.notion."総合点"')) IN ('integer','real') THEN json_extract(p.raw_json,'$.notion."総合点"') END,
           (SELECT ps.total_score FROM property_preliminary_scores ps WHERE ps.property_id=p.property_id AND ps.source_row_hash=p.row_hash ORDER BY ps.computed_at DESC LIMIT 1)
         ) AS p_score
  FROM dedup d
  LEFT JOIN property_favorites f ON f.favorite_key=d.canonical_id
  LEFT JOIN property_favorite_document_requests dr ON dr.favorite_key=d.canonical_id
  LEFT JOIN property_relay_queue q ON q.rowid=(SELECT q2.rowid FROM property_relay_queue q2 WHERE q2.canonical_id=d.canonical_id ORDER BY q2.updated_at DESC,q2.rowid DESC LIMIT 1)
  LEFT JOIN property_purchase_offers o ON o.rowid=(SELECT o2.rowid FROM property_purchase_offers o2 WHERE o2.canonical_id=d.canonical_id ORDER BY o2.updated_at DESC,o2.rowid DESC LIMIT 1)
  LEFT JOIN property_favorite_tracker t ON t.canonical_id=d.canonical_id
  LEFT JOIN properties p ON p.property_id=COALESCE(
    (SELECT p2.property_id FROM properties p2 WHERE p2.property_id=d.source_id LIMIT 1),
    (SELECT p3.property_id FROM properties p3 WHERE 'ad:'||p3.source_url=d.canonical_id ORDER BY CASE p3.source WHEN 'notion' THEN 0 ELSE 1 END, p3.last_seen DESC LIMIT 1)
  )
  LEFT JOIN property_listing_archive archive ON archive.canonical_id=d.canonical_id
  LEFT JOIN property_favorite_lifecycle lc ON lc.favorite_key=d.canonical_id AND (lc.revision=f.revision OR (f.selected=0 AND lc.revision+1=f.revision))
  LEFT JOIN properties rr ON rr.property_id=(
   SELECT pi.property_id FROM v_property_identity vi JOIN properties pi ON pi.property_id=vi.property_id
   WHERE vi.canonical_id=d.canonical_id AND vi.retired_alias=0
   AND (vi.identity_state IN ('exact_ad','confirmed_target') OR vi.property_id=f.source_id AND f.source='property')
   AND (pi.source LIKE 'terass%' OR pi.source LIKE 'reins%' OR pi.source_url LIKE 'https://picks-agent.terass.com/%/reins/%')
   AND json_valid(pi.raw_json)
   AND (json_extract(pi.raw_json,'$."元付会社"') IS NOT NULL
     OR (json_extract(pi.raw_json,'$."掲載会社商号"') IS NOT NULL AND (json_extract(pi.raw_json,'$."取引態様"') IN ('売主','代理','専任媒介','専属専任媒介','一般媒介','専任','専属専任','一般'))))
   ORDER BY pi.last_seen DESC,pi.property_id LIMIT 1)
  LEFT JOIN send_log m ON m.rowid=(
   SELECT me.rowid FROM send_log me
   WHERE me.evidence_kind='gmail_message_read' AND COALESCE(NULLIF(me.event_at,''),NULLIF(me.sent_at,'')) IS NOT NULL
    AND me.thread_ref LIKE 'https://mail.google.com/mail/%'
    AND (me.source_url=p.source_url OR me.source_url=lc.source_url OR me.source_url IN (
     SELECT vi.source_url FROM v_property_identity vi WHERE vi.canonical_id=d.canonical_id
      AND vi.retired_alias=0 AND vi.identity_state IN ('exact_ad','confirmed_target')
    ))
   ORDER BY julianday(COALESCE(NULLIF(me.event_at,''),NULLIF(me.sent_at,''))) DESC,me.rowid DESC LIMIT 1)
  WHERE ${history?"(archive.canonical_id IS NOT NULL OR lc.state IN ('ended','sold') OR t.inventory_status='ended') AND f.selected IN (0,1)": "(lc.state IS NULL OR lc.state NOT IN ('ended','sold')) AND " +(scoped?"archive.canonical_id IS NULL AND (t.inventory_status IS NULL OR t.inventory_status<>'ended') AND ":"")+ "(f.selected IS NULL OR f.selected=1 OR o.status IN ('sent','negotiating','accepted','owner_requested') OR t.offer_status IN ('sent','negotiating','accepted','owner_requested'))"}
  ORDER BY ${history?"COALESCE(archive.observed_at,lc.checked_at,d.fav_at) DESC":"d.fav_at DESC"},d.canonical_id
  LIMIT ? OFFSET ?
 `;
 const queryPage=async(offset:number)=>{
  try{return await db.prepare(sql).bind(limit,offset).all<Doc>();}
  catch(e){
   if(!String(e).includes('no such table: property_favorite_lifecycle'))throw e;
   const legacy=sql.replace('lc.state AS lc_state,lc.checked_at AS lc_at,lc.source_url AS lc_url,lc.price_man AS lc_price,lc.specs_json AS lc_specs,','')
    .replace('lc.company AS lc_company,lc.person AS lc_person,lc.phone AS lc_phone,lc.email AS lc_email,','')
    .replace(/  LEFT JOIN property_favorite_lifecycle lc[^\n]*\n/,'')
    .replace(' OR me.source_url=lc.source_url','')
    .replace(" OR lc.state IN ('ended','sold')",'')
    .replace("OR f.favorite_key IN (SELECT favorite_key FROM property_favorite_lifecycle WHERE state IN ('sold','ended'))",'')
    .replace("COALESCE(archive.observed_at,lc.checked_at,d.fav_at)",'COALESCE(archive.observed_at,d.fav_at)')
    .replace("(lc.state IS NULL OR lc.state NOT IN ('ended','sold')) AND ",'');
   return db.prepare(legacy).bind(limit,offset).all<Doc>();
  }
 };
 const joined:Doc[]=[];
 for(let offset=0;;offset+=limit){
  const res=await queryPage(offset);
  if(!res.success)throw Error('tracker_query_failed');
  const page=res.results??[];
  joined.push(...page);
  if(!opts.all||page.length<limit)break;
  if(offset>=10000)throw Error('tracker_limit_exceeded');
 }
 let items:TrackerItem[]=joined.map(r=>{
  const raw=parseJson(r.p_raw),notion=parseJson(raw.notion),mz=parseJson(r.motozuke_json);
  const address=str(r.p_address);
  const label=str(r.p_name)||str(r.label)||str(r.canonical_id);
  const area=str(r.p_pref)||areaOf(address||label);
  const pStatus=str(r.p_status).toLowerCase();
  const saleConfirm=str(notion['販売確認']);
  const endedByMaster=['inactive','sold','ended','closed','deleted'].includes(pStatus)||['掲載終了','販売終了','成約済','売却済'].includes(saleConfirm);

  const closure=r.archive_reason==='sold'?'sold':r.archive_reason==='listing_ended'?'ended':['ended','sold'].includes(str(r.lc_state))?str(r.lc_state):str(r.t_inv)==='ended'?'ended':'';
  const inventory_status:InventoryStatus=closure?'ended':VALID_INV.has(str(r.t_inv))?(str(r.t_inv) as InventoryStatus):(endedByMaster?'ended':pStatus==='active'?'available':'unknown');
  const doc_status=mapDocStatus(str(r.doc_req_status),str(r.t_doc));
  const offer_status=mapOfferStatus(str(r.offer_tbl_status),str(r.t_offer));
  const grip_evidence=verifyGrip(r.grip_evidence_json);
  const grip_status:GripStatus=inventory_status==='ended'||str(r.t_grip)==='closed'?'closed':grip_evidence.stage==='first'?'gripped':
   grip_evidence.stage==='not_first'?'ungripped':grip_evidence.stage==='sent'||grip_evidence.stage==='received'?'checking':'unverified';
  const rival_offers_count=r.t_rivals!=null&&r.t_rivals!==''?Math.trunc(Number(r.t_rivals)):null;
  const deadline_at=str(r.t_deadline);

  const computedSignal=computeAutoSignal({inventory_status,grip_status,doc_status,offer_status,rival_offers_count,deadline_at,verifiedFirst:grip_evidence.stage==='first'});
  const signal:TrackerSignal=computedSignal;

  const reins=parseJson(r.reins_raw);
  const reinsCompany=str(reins['元付会社'])||str(reins['掲載会社商号']);
  const reinsPhone=str(reins['元付電話'])||str(reins['電話番号'])||str(reins['掲載会社電話番号'])||str(reins['sender.companyTel'])||str(reins.company_propertyContactPhone)||str(reins.company_contactPhone);
  const reinsEmail=str(reins['元付メール'])||str(reins['メールアドレス'])||str(reins['sender.email'])||str(reins.company_propertyContactEmail);
  const reinsPerson=str(reins['元付担当者'])||str(reins['担当者'])||str(reins['掲載会社担当者'])||str(reins.company_propertyContactName);
  const verifiedReins=!!(reinsCompany&&(reinsPhone||reinsEmail));
  const explicitCompany=str(mz.company)||str(notion['元付会社'])||str(raw['元付会社']);
  const listedCompany=str(raw['掲載会社商号'])||str(raw['sender.companyName'])||str(raw.company_name)||str(notion['仲介会社'])||str(notion['会社名']);
  const explicitPhone=str(mz.phone)||str(raw['元付電話'])||str(notion['元付電話']);
  const explicitEmail=str(mz.email)||str(raw['元付メール']);
  const useExplicit=!!(explicitCompany&&(explicitPhone||explicitEmail));
  const observedCompany=str(r.lc_company);
  const motozuke_company=verifiedReins?reinsCompany:useExplicit?explicitCompany:observedCompany||listedCompany||explicitCompany;
  const motozuke_phone=verifiedReins?reinsPhone:useExplicit?explicitPhone:observedCompany?str(r.lc_phone):!listedCompany?'':str(raw['sender.companyTel'])||str(raw['sender.tel'])||str(raw.company_propertyContactPhone)||str(raw.company_contactPhone)||str(raw.company_mainPhone)||str(notion['電話番号']);
  const motozuke_email=verifiedReins?reinsEmail:useExplicit?explicitEmail:observedCompany?str(r.lc_email):!listedCompany?'':str(raw['sender.email'])||str(raw.company_propertyContactEmail)||str(raw.company_contactEmail)||str(raw.company_mainEmail)||str(notion['メールアドレス']);
  const contact_person=verifiedReins?reinsPerson:observedCompany&&!useExplicit?str(r.lc_person):useExplicit?str(mz.person)||str(raw['元付担当者']):!listedCompany?'':str(raw.company_propertyContactName)||str(notion['担当者']);
  const contact_role=verifiedReins?'元付（TERASS・REINS同一物件）':useExplicit?'元付（登録情報）':observedCompany||listedCompany?'掲載・取扱会社（取引態様未確認）':explicitCompany?'元付・連絡先要確認':'連絡先未確認';
  const drawing_url=safeHref(str(mz.drawing_url)||str(raw['販売図面PDFURL'])||str(raw['販売図面']));

  const specs=parseJson(r.lc_specs);
  const comparisons=[['駅名',str(specs.station).replace(/駅$/,''),str(r.p_station).replace(/駅$/,'')],['徒歩',num(specs.walk_min),num(r.p_walk)],['土地面積',num(specs.land_m2),num(r.p_land)],['建物面積',num(specs.building_m2),num(r.p_building)],['築年',num(specs.built_year),num(r.p_built)],['構造',str(specs.structure),str(r.p_structure)],['価格',num(r.lc_price),num(r.p_price)]] as const;
  const mismatches=comparisons.filter(([,a,b])=>a!=null&&a!==''&&b!=null&&b!==''&&a!==b).map(([k])=>k);
  const emptyDb=comparisons.filter(([,a,b])=>a!=null&&a!==''&&(b==null||b==='')).map(([k])=>k);
  const noSource=comparisons.filter(([,a])=>a==null||a==='').map(([k])=>k);
  const spec_audit=[mismatches.length?'DBと掲載元に差：'+mismatches.join('・'):'',emptyDb.length?'DB空欄を掲載元から補完：'+emptyDb.join('・'):'',noSource.length?'掲載元で未照合：'+noSource.join('・'):''].filter(Boolean).join(' ／ ')||'掲載元とDBの7項目が一致';
  return {
   spec_audit,land_m2:num(specs.land_m2)??num(r.p_land),building_m2:num(specs.building_m2)??num(r.p_building),
   canonical_id:str(r.canonical_id),
   favorite_revision:num(r.fav_revision),favorite_source_id:str(r.fav_source_id),favorite_source:str(r.fav_source),
   contact_role,contact_person,drawing_url,closure,archived:r.fav_selected===0&&!!closure,
   observed_at:str(r.archive_at)||str(r.lc_at),observed_price_man:num(r.lc_price),contact_url:verifiedReins?safeHref(str(r.reins_url)):observedCompany?safeHref(str(r.lc_url)):'',
   latest_email_url:directRef({thread_ref:r.mail_ref}),latest_email_result:str(r.mail_result),
   source_id:str(r.source_id),
   source:str(r.source)||'property',
   label,
   area:area==='unknown'?'エリア未確認':area,
   address,
   station:str(specs.station)||str(r.p_station),
   walk_min:num(specs.walk_min)??num(r.p_walk),
   price_man:num(r.p_price),
   gross_yield:num(r.p_yield),
   built_year:num(specs.built_year)??num(r.p_built),
   structure:str(specs.structure)||str(r.p_structure),
   genre:str(r.p_genre),
   score:num(r.p_score),
   source_url:str(r.p_url)||(str(r.canonical_id).startsWith('ad:https://')?str(r.canonical_id).slice(3):''),
   notion_page:str(r.p_notion),
   notion_board_url:str(r.offer_board_url)||str(r.relay_board_url),
   motozuke_company,
   motozuke_phone,
   motozuke_email,
   signal,
   grip_status,grip_evidence,
   inventory_status,
   doc_status,
   offer_status,
   offer_price_man:num(r.t_offer_price)??num(r.offer_tbl_price),
   seller_floor_man:num(r.t_floor),
   price_negotiation_note:str(r.t_price_note)||str(r.offer_conditions),
   rival_offers_count,
   rival_offers_note:str(r.t_rivals_note),
   deadline_at,
   deadline_note:str(r.t_deadline_note),
   auto_email_status:str(r.t_email_status)||'not_sent',
   auto_email_to:str(r.t_email_to)||motozuke_email,
   auto_email_sent_at:str(r.t_email_sent_at),
   last_mail_summary:str(r.t_mail_summary)||str(r.doc_req_note)||str(r.offer_note),
   last_mail_at:str(r.mail_at)||str(r.t_mail_at),
   updated_by:str(r.t_updated_by),
   updated_at:str(r.t_updated_at)||str(r.fav_at),
  };
 });

 if(scoped||history)items=items.filter(x=>history?!!x.closure:!x.closure);
 if(opts.signal&&VALID_SIGNALS.has(opts.signal))items=items.filter(x=>x.signal===opts.signal);
 if(opts.area&&opts.area!=='all')items=items.filter(x=>x.area===opts.area);
 if(opts.hideEnded)items=items.filter(x=>x.inventory_status!=='ended'&&x.grip_status!=='closed');

 const sort=opts.sort||'score';
 items.sort((a,b)=>{
  if(sort==='deadline'){
   const ta=a.deadline_at?Date.parse(a.deadline_at):Number.POSITIVE_INFINITY;
   const tb=b.deadline_at?Date.parse(b.deadline_at):Number.POSITIVE_INFINITY;
   if(ta!==tb)return ta-tb;
  }else if(sort==='price'){
   const pa=a.price_man??Number.POSITIVE_INFINITY,pb=b.price_man??Number.POSITIVE_INFINITY;
   if(pa!==pb)return pa-pb;
  }else if(sort==='yield'){
   const ya=a.gross_yield??-1,yb=b.gross_yield??-1;
   if(ya!==yb)return yb-ya;
  }else if(sort==='updated'){
   if(a.updated_at!==b.updated_at)return b.updated_at.localeCompare(a.updated_at);
  }
  const sa=a.score??-1,sb=b.score??-1;
  if(sa!==sb)return sb-sa;
  return b.updated_at.localeCompare(a.updated_at);
 });
 return items;
}

export async function upsertTrackerItem(db:D1Database,input:Doc,actor:string){
 const cid=str(input.canonicalId??input.canonical_id);
 if(!cid||cid.length>256)throw Error('invalid_canonical_id');
 const cur=(await db.prepare('SELECT * FROM property_favorite_tracker WHERE canonical_id=?').bind(cid).first<Doc>())??{};
 const pick=(key:string,alt:string,valid:Set<string>,fallback:string)=>{
  const has=key in input||alt in input;
  if(!has)return str(cur[alt])||fallback;
  const v=str(input[key]??input[alt]);
  if(!valid.has(v))throw Error('invalid_'+alt);
  return v;
 };
 const inv=pick('inventoryStatus','inventory_status',VALID_INV,'unknown') as InventoryStatus;
 const claimedGrip=pick('gripStatus','grip_status',VALID_GRIP,'unverified') as GripStatus;
 const grip=claimedGrip==='gripped'?'checking':claimedGrip;
 const doc=pick('docStatus','doc_status',VALID_DOC,'pending') as DocStatus;
 const offer=pick('offerStatus','offer_status',VALID_OFFER,'none') as OfferStatus;

 const optNum=(k1:string,k2:string,max:number)=>{
  if(!(k1 in input)&&!(k2 in input))return num(cur[k2]);
  const raw=input[k1]??input[k2];
  if(raw===null||raw==='')return null;
  const n=Number(raw);
  if(!Number.isFinite(n)||n<0||n>max)throw Error('invalid_'+k2);
  return n;
 };
 const optStr=(k1:string,k2:string,maxLen:number)=>{
  if(!(k1 in input)&&!(k2 in input))return str(cur[k2]);
  return str(input[k1]??input[k2]).slice(0,maxLen);
 };

 const offerPrice=optNum('offerPriceMan','offer_price_man',1000000);
 const sellerFloor=optNum('sellerFloorMan','seller_floor_man',1000000);
 const rivalCount=optNum('rivalOffersCount','rival_offers_count',99);
 const rivalInt=rivalCount===null?null:Math.trunc(rivalCount);
 const deadlineAt=optStr('deadlineAt','deadline_at',40);
 const deadlineNote=optStr('deadlineNote','deadline_note',200);
 const priceNote=optStr('priceNegotiationNote','price_negotiation_note',300);
 const rivalNote=optStr('rivalOffersNote','rival_offers_note',200);
 const mailSummary=optStr('lastMailSummary','last_mail_summary',500);
 const mailAt=optStr('lastMailAt','last_mail_at',40);
 const label=optStr('label','label',240);
 const sourceId=optStr('sourceId','source_id',160);
 const autoEmailStatus=optStr('autoEmailStatus','auto_email_status',40)||'not_sent';
 const autoEmailTo=optStr('autoEmailTo','auto_email_to',160);
 const autoEmailSentAt=optStr('autoEmailSentAt','auto_email_sent_at',40);
 const autoEmailMid=optStr('autoEmailMessageId','auto_email_message_id',160);

 let signal:TrackerSignal;
 if('signal' in input&&str(input.signal)&&str(input.signal)!=='auto'){
  const sv=str(input.signal);
  if(!VALID_SIGNALS.has(sv))throw Error('invalid_signal');
  signal=sv==='green'?'yellow':sv as TrackerSignal;
 }else{
  signal=computeAutoSignal({inventory_status:inv,grip_status:grip,doc_status:doc,offer_status:offer,rival_offers_count:rivalInt,deadline_at:deadlineAt});
 }
 const updatedBy=str(input.updatedBy??input.updated_by).slice(0,40)||actor;
 const nowIso=new Date().toISOString();

 const r=await db.prepare(`
  INSERT INTO property_favorite_tracker(
    canonical_id,source_id,label,signal,grip_status,inventory_status,doc_status,offer_status,
    offer_price_man,seller_floor_man,price_negotiation_note,rival_offers_count,rival_offers_note,
    deadline_at,deadline_note,auto_email_status,auto_email_to,auto_email_sent_at,auto_email_message_id,
    last_mail_summary,last_mail_at,updated_by,updated_at
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(canonical_id) DO UPDATE SET
    source_id=COALESCE(NULLIF(excluded.source_id,''),property_favorite_tracker.source_id),
    label=COALESCE(NULLIF(excluded.label,''),property_favorite_tracker.label),
    signal=excluded.signal,grip_status=excluded.grip_status,inventory_status=excluded.inventory_status,
    doc_status=excluded.doc_status,offer_status=excluded.offer_status,
    offer_price_man=excluded.offer_price_man,seller_floor_man=excluded.seller_floor_man,
    price_negotiation_note=excluded.price_negotiation_note,rival_offers_count=excluded.rival_offers_count,
    rival_offers_note=excluded.rival_offers_note,deadline_at=excluded.deadline_at,deadline_note=excluded.deadline_note,
    auto_email_status=excluded.auto_email_status,auto_email_to=excluded.auto_email_to,
    auto_email_sent_at=excluded.auto_email_sent_at,auto_email_message_id=excluded.auto_email_message_id,
    last_mail_summary=excluded.last_mail_summary,last_mail_at=excluded.last_mail_at,
    updated_by=excluded.updated_by,updated_at=excluded.updated_at
 `).bind(
  cid,sourceId||null,label||null,signal,grip,inv,doc,offer,
  offerPrice,sellerFloor,priceNote||null,rivalInt,rivalNote||null,
  deadlineAt||null,deadlineNote||null,autoEmailStatus,autoEmailTo||null,autoEmailSentAt||null,autoEmailMid||null,
  mailSummary||null,mailAt||null,updatedBy,nowIso
 ).run();
 if(!r.success)throw Error('tracker_write_failed');
 const saved=await db.prepare('SELECT * FROM property_favorite_tracker WHERE canonical_id=?').bind(cid).first<Doc>();
 if(!saved)throw Error('tracker_readback_failed');
 return saved;
}

const SIG_LABEL:Record<TrackerSignal,string>={green:'🟢 順調・グリップ',yellow:'🟡 要確認・交渉中',red:'🔴 要注意・緊急/終了'};
const GRIP_LABEL:Record<GripStatus,string>={gripped:'グリップ中',checking:'確認中',ungripped:'未グリップ',closed:'終了',unverified:'未確認'};
const INV_LABEL:Record<InventoryStatus,string>={available:'在庫あり',negotiating:'商談中',under_offer:'申込あり',ended:'掲載終了・成約未確認',unknown:'未確認'};
const DOC_LABEL:Record<DocStatus,string>={not_sent:'未請求',email_sent:'メール送信済',form_sent:'フォーム済',received:'資料受領済',hold:'保留',pending:'待機'};
const OFF_LABEL:Record<OfferStatus,string>={none:'未依頼',owner_requested:'GO済・未送信',sent:'買付送信済',negotiating:'指値交渉中',accepted:'指値通過',rejected:'却下/見送り',withdrawn:'取下げ'};

export function renderFavoriteTrackerPage(items:TrackerItem[],params:{signal:string;area:string;hideEnded:boolean;sort:string;view?:'active'|'closed'}){
 const counts={total:items.length,green:0,yellow:0,red:0,offers:0,emails:0};
 for(const x of items){
  counts[x.signal]++;
  if(!['none','withdrawn','rejected'].includes(x.offer_status))counts.offers++;
  if(x.motozuke_email)counts.emails++;
 }
 const qs=(patch:Record<string,string>)=>{
  const u=new URLSearchParams({mode:'tracker',...(params.view==='closed'?{view:'closed'}:{}),signal:params.signal,area:params.area,sort:params.sort,...(params.hideEnded?{hideEnded:'1'}:{}),...patch});
  if(!u.get('view'))u.delete('view');
  if(!u.get('hideEnded'))u.delete('hideEnded');
  return '/api/private-kanashin?'+u.toString();
 };
 const rowsHtml=items.map(x=>{
  const adHref=safeHref(x.source_url);
  const documentHref=safeHref(x.drawing_url);
  const href=adHref||documentHref||safeHref(x.notion_page)||safeHref(x.notion_board_url);
  const boardHref=safeHref(x.notion_board_url);
  const scoreHtml=x.score!==null?'<span class="sc '+(x.score>=70?'sc-hi':x.score>=55?'sc-mid':'sc-lo')+'">'+esc(x.score.toFixed(1))+'点</span>':'<span class="sc sc-na">未採点</span>';
  const walkTxt=x.walk_min!==null?'徒歩'+x.walk_min+'分':'徒歩?';
  const priceTxt=(x.observed_price_man??x.price_man)!=null?(x.observed_price_man??x.price_man)!.toLocaleString('ja-JP')+'万円':'価格?';
  const yieldTxt=x.gross_yield!==null?x.gross_yield.toFixed(1)+'%':'利回り?';
  const builtTxt=x.built_year!==null?x.built_year+'年築':'築年?';
  const structTxt=x.structure||'構造?';
  const floorTxt=x.seller_floor_man!==null?'<div class="sub">減額ライン：<b>'+esc(x.seller_floor_man)+'万円</b></div>':'';
  const offerPriceTxt=x.offer_price_man!==null?'<b>'+esc(x.offer_price_man)+'万円</b>':'';
  const rivalCls=x.rival_offers_count===null?'bd-na':x.rival_offers_count===0?'bd-g':x.rival_offers_count===1?'bd-y':'bd-r';
  const rivalTxt=x.rival_offers_count===null?'未確認':x.rival_offers_count+'件';
  let dlCls='bd-na';
  if(x.deadline_at){
   const dMs=Date.parse(x.deadline_at)-Date.now();
   dlCls=Number.isFinite(dMs)&&dMs<=48*3600*1000?'bd-r':Number.isFinite(dMs)&&dMs<=5*86400*1000?'bd-y':'bd-g';
  }
  const emailBadge=x.auto_email_status==='sent'?'<span class="bd bd-g">自動送信済</span>':x.motozuke_email?'<span class="bd bd-y">メール特定済</span>':'<span class="bd bd-na">メール未特定</span>';
  const contactHtml='<div class="contact"><b>'+esc(x.contact_role)+'</b><div>'+esc(x.motozuke_company||'会社名未確認')+' / '+esc(x.contact_person||'担当者未確認')+'</div><div>'+(x.motozuke_phone?'<a href="tel:'+esc(x.motozuke_phone.replace(/[^0-9+]/g,''))+'">'+esc(x.motozuke_phone)+'</a>':'電話未確認')+' / '+(x.motozuke_email&&/^[^\\s@]+@[^\\s@]+$/.test(x.motozuke_email)?'<a href="mailto:'+esc(x.motozuke_email)+'">'+esc(x.motozuke_email)+'</a>':'メール未確認')+'</div></div>';
  const selection=esc(JSON.stringify({key:x.canonical_id,id:x.favorite_source_id,source:x.favorite_source,expectedRevision:x.favorite_revision,selected:false}));
  const dataAttr=esc(JSON.stringify({
   canonical_id:x.canonical_id,label:x.label,signal:x.signal,grip_status:x.grip_status,inventory_status:x.inventory_status,
   doc_status:x.doc_status,offer_status:x.offer_status,offer_price_man:x.offer_price_man,seller_floor_man:x.seller_floor_man,
   price_negotiation_note:x.price_negotiation_note,rival_offers_count:x.rival_offers_count,rival_offers_note:x.rival_offers_note,
   deadline_at:x.deadline_at,deadline_note:x.deadline_note
  }));
  const statusLabel=x.closure==='sold'?'売却済み（原掲載で確認）':x.closure?'掲載終了（成約未確認）':INV_LABEL[x.inventory_status];
  const sourceContact=x.contact_url?'<a href="'+esc(x.contact_url)+'" target="_blank" rel="noopener noreferrer">連絡先の出典 ↗</a>':'';
  const emailLink=x.latest_email_url?'<a class="mail-link" href="'+esc(x.latest_email_url)+'" target="_blank" rel="noopener noreferrer">最新メール原文 ↗</a>':'<span>メール原文未照合</span>';
  const stages={unverified:'正式PDF送信未確認',sent:'PDF送信済・受領未確認',received:'受領済・一番手未確認',not_first:'二番手以降・グリップなし',first:'一番手確認済・グリップ済み'};
  const gripLinks=[['送信PDFのメール',x.grip_evidence.sent],['受領返信',x.grip_evidence.received],['番手の原文',x.grip_evidence.rank]].map(([label,link])=>link?'<a href="'+esc(link)+'" target="_blank" rel="noopener noreferrer">'+label+' ↗</a>':'').filter(Boolean).join(' ｜ ');
  const quick='<dl class="purchase-quick"><div><dt>指値の目線</dt><dd>'+esc(x.seller_floor_man!==null?x.seller_floor_man+'万円（記録値）':'未確認')+'</dd></div><div><dt>在庫</dt><dd>'+esc(statusLabel)+'</dd></div><div><dt>資料</dt><dd>'+esc(DOC_LABEL[x.doc_status])+'</dd></div><div><dt>競合買付</dt><dd>'+esc(rivalTxt)+'</dd></div></dl>';
   const comm='<details class="comm"><summary>価格・在庫・やり取りの要約</summary><dl>'+
   '<dt>売出価格</dt><dd>'+esc(x.observed_price_man!=null?x.observed_price_man.toLocaleString('ja-JP')+'万円（掲載元）':priceTxt+'（DB登録・現在額は未確認）')+'</dd><dt>売主の価格回答</dt><dd>'+esc(x.seller_floor_man!==null?x.seller_floor_man+'万円（記録値）':'未確認')+'</dd>'+
   '<dt>こちらの打診・買付</dt><dd>'+esc(OFF_LABEL[x.offer_status])+offerPriceTxt+'</dd><dt>競合買付</dt><dd>'+esc(rivalTxt+(x.rival_offers_note?' ｜ '+x.rival_offers_note:''))+'</dd><dt>資料の進捗</dt><dd>'+esc(DOC_LABEL[x.doc_status])+'</dd><dt>在庫状況</dt><dd>'+esc(statusLabel+(x.observed_at?' / 掲載確認 '+x.observed_at:''))+'</dd>'+
   '<dt>最新メールの記録</dt><dd>'+esc(x.latest_email_result||'未確認')+' '+esc(x.last_mail_at)+'</dd>'+
   '<dt>懸念・交渉メモ（台帳）</dt><dd>'+esc(x.price_negotiation_note||'未確認')+'</dd>'+
   '<dt>やり取り要約（台帳）</dt><dd>'+esc(x.last_mail_summary||'要約未登録')+'</dd></dl></details>';
  return '<tr class="row-'+x.signal+(x.closure?' row-closed':'')+'">'+
   '<td class="select-cell"><input type="checkbox" class="pick" aria-label="'+esc(x.label)+'を選択" data-favorite="'+selection+'" '+(x.favorite_revision===null?'disabled':'')+'></td>'+
   '<td data-label="信号"><span class="sig sig-'+x.signal+'">'+esc(SIG_LABEL[x.signal])+'</span><div class="sub">'+esc(x.grip_status==='closed'?'終了':stages[x.grip_evidence.stage])+'</div>'+gripLinks+'</td>'+
   '<td class="num" data-label="点数">'+scoreHtml+'</td>'+
   '<td class="property-cell"><div class="ttl">'+(href?'<a target="_blank" rel="noopener noreferrer" href="'+esc(href)+'">'+esc(x.label)+'</a>':esc(x.label))+'</div>'+
     '<div class="spec"><span class="area">'+esc(x.area)+'</span> '+esc(x.station||'駅未確認')+' / '+esc(walkTxt)+' / <b>'+esc(priceTxt)+'</b> / <b>'+esc(yieldTxt)+'</b> / '+esc(builtTxt)+' / '+esc(structTxt)+' / 土地 '+esc(x.land_m2!=null?x.land_m2+'㎡':'未確認')+' / 建物 '+esc(x.building_m2!=null?x.building_m2+'㎡':'未確認')+'</div>'+
     '<div class="sub spec-audit">'+esc(x.spec_audit)+'</div>'+quick+
     '<div class="links">'+(adHref?'<a target="_blank" rel="noopener noreferrer" href="'+esc(adHref)+'">元広告 ↗</a>':'<span>元広告未取得</span>')+(documentHref?' <a target="_blank" rel="noopener noreferrer" href="'+esc(documentHref)+'">販売図面 ↗</a>':' <span>図面URL未取得</span>')+'</div>'+contactHtml+sourceContact+'<div class="mail-progress">'+emailLink+comm+'</div>'+renderInvestmentScenario(x.observed_price_man??x.price_man,x.built_year,x.structure)+
   '</td>'+
   '<td data-label="在庫"><span class="bd '+(x.inventory_status==='available'?'bd-g':x.inventory_status==='ended'?'bd-r':'bd-y')+'">'+esc(statusLabel)+'</span></td>'+
   '<td data-label="資料請求"><span class="bd '+(x.doc_status==='received'?'bd-g':x.doc_status==='hold'||x.doc_status==='not_sent'?'bd-r':'bd-y')+'">'+esc(DOC_LABEL[x.doc_status])+'</span><div class="sub">'+emailBadge+'</div></td>'+
   '<td data-label="買付・価格確認"><span class="bd '+(x.offer_status==='accepted'?'bd-g':x.offer_status==='rejected'?'bd-r':x.offer_status==='none'?'bd-na':'bd-y')+'">'+esc(OFF_LABEL[x.offer_status])+'</span> '+offerPriceTxt+(floorTxt||'<div class="sub">減額ライン未確認</div>')+(x.price_negotiation_note?'<div class="sub">'+esc(x.price_negotiation_note.slice(0,60))+'</div>':'')+'</td>'+
   '<td data-label="他の買付"><span class="bd '+rivalCls+'">'+esc(rivalTxt)+'</span>'+(x.rival_offers_note?'<div class="sub">'+esc(x.rival_offers_note)+'</div>':'')+'</td>'+
   '<td data-label="期限">'+(x.deadline_at?'<span class="bd '+dlCls+'">'+esc(x.deadline_at.slice(0,16))+'</span>':'<span class="bd bd-na">期限なし</span>')+(x.deadline_note?'<div class="sub">'+esc(x.deadline_note)+'</div>':'')+'</td>'+
   '<td class="action-cell"><button type="button" class="ebtn" data-item="'+dataAttr+'">更新</button>'+(x.favorite_revision!==null?'<button class="remove-one" type="button" data-favorite="'+selection+'">お気に入りから外す</button>':'')+(x.archived?'<span>お気に入り解除済み</span>':'')+(boardHref?' <a class="elink" target="_blank" rel="noopener noreferrer" href="'+esc(boardHref)+'">ボード</a>':'')+'</td>'+
  '</tr>';
 }).join('');

 return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>お気に入り物件 進捗・買付・期限一覧表</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4f6f5;color:#172521;font:14px/1.5 system-ui,-apple-system,sans-serif}
.wrap{max-width:1440px;margin:0 auto;padding:16px}
.top{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;background:#fff;border:1px solid #d5dfdc;border-radius:12px;padding:14px 16px;margin-bottom:14px}
.top h1{margin:0;font-size:20px;color:#0e3d38}.top .sub{font-size:12px;color:#52645e}
.nav{display:flex;gap:8px;flex-wrap:wrap}.nav a{display:inline-block;padding:8px 12px;border-radius:8px;text-decoration:none;font-weight:700;border:1px solid #b6c6c1;color:#124540;background:#fff}
.nav a.pri{background:#0f5c56;color:#fff;border-color:#0f5c56}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin-bottom:14px}
.kpi{background:#fff;border:1px solid #d5dfdc;border-radius:10px;padding:10px 12px}.kpi span{display:block;font-size:12px;color:#556660}.kpi b{font-size:20px}
.kpi.g{border-left:5px solid #16a34a}.kpi.y{border-left:5px solid #d97706}.kpi.r{border-left:5px solid #dc2626}
.bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;background:#fff;border:1px solid #d5dfdc;border-radius:10px;padding:10px 12px;margin-bottom:14px}
.bar a{padding:5px 10px;border-radius:6px;border:1px solid #c3d1cd;text-decoration:none;color:#173b37;font-size:13px;background:#f9fbfa}
.bar a.on{background:#0f5c56;color:#fff;border-color:#0f5c56;font-weight:700}
.bar .sep{width:1px;height:20px;background:#d5dfdc;margin:0 4px}
.purchase-quick{display:none}
.tbl-wrap{overflow-x:auto;background:#fff;border:1px solid #d5dfdc;border-radius:12px}
table{width:100%;border-collapse:collapse;min-width:1080px}
th{background:#eef4f2;color:#173b37;font-size:12px;text-align:left;padding:10px 8px;border-bottom:2px solid #cbd7d3;position:sticky;top:0}
td{padding:10px 8px;border-bottom:1px solid #e4ebe9;vertical-align:top}
tr.row-green{background:#f0fdf4}tr.row-yellow{background:#fffbeb}tr.row-red{background:#fef2f2}
.sig{display:inline-block;padding:3px 8px;border-radius:999px;font-size:12px;font-weight:700;white-space:nowrap}
.sig-green{background:#dcfce7;color:#166534;border:1px solid #86efac}
.sig-yellow{background:#fef3c7;color:#92400e;border:1px solid #fcd34d}
.sig-red{background:#fee2e2;color:#991b1b;border:1px solid #fca5a5}
.sc{display:inline-block;padding:3px 8px;border-radius:8px;font-weight:800;font-size:14px;white-space:nowrap}
.sc-hi{background:#0f5c56;color:#fff}.sc-mid{background:#d97706;color:#fff}.sc-lo{background:#64748b;color:#fff}.sc-na{background:#e2e8f0;color:#475569;font-size:12px}
.bd{display:inline-block;padding:2px 7px;border-radius:6px;font-size:12px;font-weight:700;white-space:nowrap}
.bd-g{background:#dcfce7;color:#166534}.bd-y{background:#fef3c7;color:#92400e}.bd-r{background:#fee2e2;color:#991b1b}.bd-na{background:#e2e8f0;color:#475569}
.ttl a{font-weight:700;color:#0b4f4a;text-decoration:none}.ttl a:hover{text-decoration:underline}
.spec{font-size:12px;color:#2c3e39;margin-top:3px}.area{display:inline-block;background:#e0f2fe;color:#075985;padding:1px 6px;border-radius:4px;font-weight:700}
.sub{font-size:11px;color:#52645e;margin-top:3px}
.ebtn{padding:5px 10px;border-radius:6px;border:1px solid #0f5c56;background:#fff;color:#0f5c56;font-weight:700;cursor:pointer}
.ebtn:hover{background:#0f5c56;color:#fff}.elink{font-size:12px;color:#0f5c56;margin-left:4px}
dialog{border:1px solid #b6c6c1;border-radius:12px;padding:0;max-width:540px;width:94vw;max-height:90vh;max-height:90dvh;overflow:hidden;box-shadow:0 14px 40px rgba(0,0,0,.2)}
dialog::backdrop{background:rgba(0,0,0,.25)}
#ef{display:flex;flex-direction:column;max-height:calc(90vh - 2px);max-height:calc(90dvh - 2px);min-height:0}
.ed-head{flex:none;display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid #d5dfdc;background:#fff}
.ed-head h2{flex:1;min-width:0;overflow-wrap:anywhere;margin:0}
.ed-close{flex:none;min-height:44px;padding:8px 12px;border:1px solid #b6c6c1;border-radius:8px;background:#fff;color:#0f5c56;font:inherit;font-weight:700;cursor:pointer}
.ed-body{min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:14px}
dialog h2{margin:0;font-size:17px}.fg{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.fg label{display:flex;flex-direction:column;font-size:12px;font-weight:700;gap:4px}.fg .full{grid-column:1/-1}
.fg input,.fg select{padding:7px 8px;border:1px solid #b6c6c1;border-radius:6px;font:inherit}
.acts{flex:none;display:flex;justify-content:flex-end;gap:8px;padding:10px 14px;padding-bottom:max(10px,env(safe-area-inset-bottom));border-top:1px solid #d5dfdc;background:#fff}
.acts button{min-height:44px;padding:8px 14px;border-radius:8px;border:1px solid #b6c6c1;font-weight:700;cursor:pointer}
.acts .save{background:#0f5c56;color:#fff;border-color:#0f5c56}
.bulk{position:sticky;top:0;z-index:5;background:#fff;display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:8px;border:1px solid #d5dfdc;border-radius:10px}
.bulk button{min-height:44px;font-size:15px;font-weight:700;border:1px solid #0f5c56;border-radius:8px;background:#fff;color:#0f5c56;padding:8px}
.bulk button:disabled{opacity:.55}.pick,#select-all{width:22px;height:22px;accent-color:#0f5c56}
.tbl-wrap{overflow:auto;max-height:72vh;max-height:72dvh;overscroll-behavior:contain}
thead{position:sticky;top:0;z-index:3;background:#eef4f2}
th{z-index:3}.links,.contact{margin-top:7px;overflow-wrap:anywhere}.links a,.contact a{color:#075985;text-decoration:underline}.links span{color:#52645e}.contact{font-size:13px}
.ttl a{text-decoration:underline;text-underline-offset:3px}
@media(max-width:700px){
 body{font-size:16px}.wrap{padding:8px}.top{padding:10px}.top h1{font-size:19px}.top .sub{font-size:13px}
 .kpis{grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}.kpi{padding:6px}.kpi span{font-size:12px}.kpi b{font-size:18px}
 .bar{padding:8px;gap:5px}.bar a{font-size:14px;padding:8px;min-height:40px}.bar .sep{display:none}
 .bulk{position:static}.tbl-wrap{max-height:76vh;max-height:76dvh;overflow-y:auto;overflow-x:hidden}
 table,tbody{display:block;width:100%;min-width:0}thead{display:block;position:sticky;top:0;z-index:4}
 thead tr{display:grid;grid-template-columns:44px minmax(0,1fr);align-items:center}
 thead th{display:none;position:static;font-size:15px;padding:10px 6px}
 thead .select-cell,thead .property-head{display:block}
 tbody tr{display:grid;grid-template-columns:40px repeat(2,minmax(0,1fr));padding:10px 8px;gap:6px 8px;border-bottom:2px solid #cbd7d3}
 tbody td{padding:0;min-width:0;border:0;font-size:15px;overflow-wrap:anywhere}
 tbody .select-cell{grid-column:1;grid-row:1;padding:4px 0}
 tbody .property-cell{grid-column:2/-1;grid-row:1}
 tbody td[data-label="信号"]{grid-column:2;grid-row:2}
 tbody td[data-label="点数"]{grid-column:3;grid-row:2}
 tbody td[data-label]:not([data-label="信号"]):not([data-label="点数"]){grid-column:auto}
 tbody td[data-label="在庫"],tbody td[data-label="買付・価格確認"],tbody td[data-label="期限"]{grid-column:2}
 tbody td[data-label="資料請求"],tbody td[data-label="他の買付"]{grid-column:3}
 tbody td[data-label]::before{content:attr(data-label);display:block;font-size:13px;font-weight:700;color:#52645e;margin-bottom:2px}
 tbody .action-cell{grid-column:3;align-self:end}
 .purchase-quick{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin:8px 0}.purchase-quick div{background:#f5f8f7;border-radius:6px;padding:5px;min-width:0}.purchase-quick dt{font-size:12px;color:#52645e}.purchase-quick dd{font-size:14px;font-weight:700;margin:1px 0}
 tbody td[data-label="在庫"],tbody td[data-label="資料請求"],tbody td[data-label="買付・価格確認"],tbody td[data-label="他の買付"]{display:none}
 .ttl{font-size:18px;font-weight:700;line-height:1.4}.spec,.contact,.links{font-size:15px;line-height:1.5}
 .sub,.sig,.bd{font-size:13px;white-space:normal}.sc{font-size:16px}.ebtn{min-height:44px;width:100%;font-size:16px}
 dialog{width:calc(100% - 16px);max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px)}#ef{max-height:calc(100vh - 26px);max-height:calc(100dvh - 26px)}.ed-head{padding:8px 10px}.ed-head h2{font-size:15px;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.ed-close{font-size:16px}.ed-body{padding:12px}.fg{grid-template-columns:1fr}.fg label{font-size:15px;min-width:0}.fg input,.fg select{font-size:16px;min-height:44px;min-width:0;width:100%}.acts button{min-height:44px;font-size:16px;flex:1}
}
tr.row-closed{filter:grayscale(1);background:#e8ebed!important}
tr.row-closed td{background:#e8ebed!important}
.remove-one,.mail-link,.lifecycle-tabs a{display:inline-block;padding:8px 10px;min-height:40px;margin:4px 4px 4px 0}
.lifecycle-tabs{margin-bottom:8px}.comm{padding:5px 0}.comm summary{cursor:pointer}.comm dt{font-weight:650}.comm dd{margin:0 0 7px;overflow-wrap:anywhere}.mail-progress{padding-top:4px}
${investmentScenarioStyle}
</style></head><body><main class="wrap">
<header class="top">
 <div><h1>📊 お気に入り物件 進捗・買付・タイムリミット一覧表</h1><p><a href="/api/private-kanashin?mode=research&amp;sort=new">仕入れ調査候補を見る</a></p>
 <div class="sub">全AI（Muse / Dots / ChatGPT / Claude / Codex / Antigravity）共通のD1進捗正本・デフォルト総合点数順</div></div>
 <div class="nav">
  <a href="/api/private-kanashin?mode=inventory&amp;bank=all">← 物件検索へ戻る</a>
  <a class="pri" href="/api/property-export?scope=contacts">📥 元付連絡先Excel</a>
 </div>
</header>
<section class="kpis">
 <div class="kpi"><span>対象物件</span><b>${counts.total}件</b></div>
 <div class="kpi g"><span>🟢 グリーン（グリップ中）</span><b>${counts.green}件</b></div>
 <div class="kpi y"><span>🟡 イエロー（要確認・交渉中）</span><b>${counts.yellow}件</b></div>
 <div class="kpi r"><span>🔴 レッド（緊急/終了/未着手）</span><b>${counts.red}件</b></div>
 <div class="kpi"><span>📝 買付進行中</span><b>${counts.offers}件</b></div>
 <div class="kpi"><span>✉️ 元付メール特定済</span><b>${counts.emails}件</b></div>
</section>
<nav class="bar">
 <a class="${!params.signal?'on':''}" href="${esc(qs({signal:''}))}">全信号</a>
 <a class="${params.signal==='green'?'on':''}" href="${esc(qs({signal:'green'}))}">🟢 緑</a>
 <a class="${params.signal==='yellow'?'on':''}" href="${esc(qs({signal:'yellow'}))}">🟡 黄</a>
 <a class="${params.signal==='red'?'on':''}" href="${esc(qs({signal:'red'}))}">🔴 赤</a>
 <span class="sep"></span>
 <a class="${params.area==='all'?'on':''}" href="${esc(qs({area:'all'}))}">全エリア</a>
 <a class="${params.area==='東京都'?'on':''}" href="${esc(qs({area:'東京都'}))}">東京</a>
 <a class="${params.area==='神奈川県'?'on':''}" href="${esc(qs({area:'神奈川県'}))}">神奈川</a>
 <a class="${params.area==='埼玉県'?'on':''}" href="${esc(qs({area:'埼玉県'}))}">埼玉</a>
 <a class="${params.area==='千葉県'?'on':''}" href="${esc(qs({area:'千葉県'}))}">千葉</a>
 <span class="sep"></span>

 <span class="sep"></span>
 <a class="${params.sort==='score'?'on':''}" href="${esc(qs({sort:'score'}))}">点数順</a>
 <a class="${params.sort==='deadline'?'on':''}" href="${esc(qs({sort:'deadline'}))}">期限近い順</a>
 <a class="${params.sort==='yield'?'on':''}" href="${esc(qs({sort:'yield'}))}">利回り順</a>
 <a class="${params.sort==='price'?'on':''}" href="${esc(qs({sort:'price'}))}">価格安い順</a>
</nav>
<nav class="lifecycle-tabs" aria-label="お気に入りの表示">
 <a href="${esc(qs({view:'',signal:'',area:'all'}))}" ${params.view!=='closed'?'aria-current="page"':''}>通常のお気に入り・交渉</a>
 <a href="${esc(qs({view:'closed',signal:'',area:'all'}))}" ${params.view==='closed'?'aria-current="page"':''}>掲載終了・売却済み履歴</a>
</nav>
<div class="bulk"><button id="remove-selected" type="button" disabled>選択をお気に入りから外す</button><span id="selected-count" aria-live="polite">0件選択</span><span class="sub">進行中の買付・履歴は保持</span><span id="bulk-result" role="status"></span></div>
<div class="tbl-wrap"><table><thead><tr>
 <th class="select-cell"><input id="select-all" type="checkbox" aria-label="全件選択"></th><th>信号 / グリップ</th><th>点数</th><th class="property-head">物件・価格・利回り・進捗・連絡先</th>
 <th>在庫</th><th>資料請求 / 自動メール</th><th>買付・指値・減額ライン</th><th>ライバル買付</th><th>タイムリミット</th><th>操作</th>
</tr></thead><tbody>${rowsHtml||'<tr><td colspan="10">該当するお気に入り・買付対象物件がありません。</td></tr>'}</tbody></table></div>
<dialog id="ed" aria-labelledby="et"><form id="ef" method="dialog">
 <header class="ed-head"><button type="button" id="ed-back" class="ed-close" autofocus>&larr; &#25147;&#12427;</button><h2 id="et">進捗を更新</h2></header>
 <input type="hidden" name="canonical_id">
 <div class="ed-body"><div class="fg">
  <label>信号色<select name="signal"><option value="auto">自動判定</option><option value="green">🟢 グリーン（順調/グリップ）</option><option value="yellow">🟡 イエロー（要確認/交渉中）</option><option value="red">🔴 レッド（緊急/終了）</option></select></label>
  <label>グリップ状態<select name="grip_status"><option value="gripped" disabled>グリップ済み（メール証跡から自動判定）</option><option value="checking">確認中</option><option value="ungripped">未グリップ</option><option value="closed">終了</option><option value="unverified">未確認</option></select></label>
  <label>在庫状況<select name="inventory_status"><option value="available">在庫あり</option><option value="negotiating">商談中</option><option value="under_offer">申込あり</option><option value="ended">終了/成約済</option><option value="unknown">未確認</option></select></label>
  <label>資料請求<select name="doc_status"><option value="pending">待機</option><option value="not_sent">未請求</option><option value="email_sent">メール送信済</option><option value="form_sent">フォーム送信済</option><option value="received">資料受領済</option><option value="hold">保留</option></select></label>
  <label>買付ステータス<select name="offer_status"><option value="none">未依頼</option><option value="owner_requested">本人GO済・未送信</option><option value="sent">買付送信済</option><option value="negotiating">指値交渉中</option><option value="accepted">指値通過</option><option value="rejected">却下/見送り</option><option value="withdrawn">取下げ</option></select></label>
  <label>買付希望額（万円）<input type="number" step="1" name="offer_price_man" placeholder="例: 650"></label>
  <label>減額可能ライン（万円）<input type="number" step="1" name="seller_floor_man" placeholder="いくらまで減額可か"></label>
  <label>ライバル買付件数<input type="number" step="1" min="0" name="rival_offers_count" placeholder="例: 0, 1, 2"></label>
  <label>タイムリミット<input type="text" name="deadline_at" placeholder="2026-12-10 17:00"></label>
  <label>期限メモ<input type="text" name="deadline_note" placeholder="例: 2番手締切"></label>
  <label class="full">指値・交渉メモ<input type="text" name="price_negotiation_note" placeholder="例: 700万まで減額可と回答あり"></label>
  <label class="full">ライバル状況メモ<input type="text" name="rival_offers_note" placeholder="例: 1番手あり・融資特約つき"></label>
 </div></div>
 <div class="acts"><button type="button" id="ec">キャンセル</button><button type="submit" class="save">保存</button></div>
</form></dialog>
<script>(function(){
 const picks=Array.from(document.querySelectorAll('.pick:not(:disabled)')),all=document.getElementById('select-all'),remove=document.getElementById('remove-selected'),count=document.getElementById('selected-count'),result=document.getElementById('bulk-result');
 const refresh=()=>{const enabled=picks.filter(x=>!x.disabled),n=enabled.filter(x=>x.checked).length;count.textContent=n+'件選択';remove.disabled=!n;all.checked=!!enabled.length&&n===enabled.length;all.indeterminate=n>0&&n<enabled.length;};
 all.addEventListener('change',()=>{picks.filter(x=>!x.disabled).forEach(x=>x.checked=all.checked);refresh();});picks.forEach(x=>x.addEventListener('change',refresh));refresh();
 remove.addEventListener('click',async()=>{const selected=picks.filter(x=>!x.disabled&&x.checked);if(!selected.length)return;remove.disabled=true;all.disabled=true;let ok=0,fail=0;for(const x of selected){x.disabled=true;try{const r=await fetch('/api/property-favorites',{method:'POST',headers:{'Content-Type':'application/json'},body:x.dataset.favorite});if(!r.ok)throw Error('save');ok++;x.checked=false;const tr=x.closest('tr');tr.style.opacity='.5';}catch{fail++;x.disabled=false;}}result.textContent=ok+'件解除・'+fail+'件失敗。進行中の買付は一覧に残ります。履歴は保持されます。';if(!fail)location.reload();else{all.disabled=false;refresh();}});
 document.querySelectorAll('.remove-one').forEach(btn=>btn.addEventListener('click',async()=>{
  btn.disabled=true;
  try{const r=await fetch('/api/property-favorites',{method:'POST',headers:{'Content-Type':'application/json'},body:btn.dataset.favorite});if(!r.ok)throw Error('save');location.reload();}
  catch{btn.disabled=false;result.textContent='解除できませんでした。ページを更新して最新状態を確認してください。';}
 }));
 const dlg=document.getElementById('ed'),frm=document.getElementById('ef'),ttl=document.getElementById('et');
 const back=document.getElementById('ed-back'),cancel=document.getElementById('ec'),save=frm.querySelector('.save'),scrollBody=frm.querySelector('.ed-body');
 let initial='',saving=false,opener=null;
 const snapshot=()=>JSON.stringify(Array.from(new FormData(frm).entries()));
 const closeEditor=()=>{if(saving)return;if(snapshot()!==initial&&!window.confirm('♁0⁄5⌸4ሹ8≹3☵6ቃ4ぷ2⚂0ሷ5ሹ0└7ቂ6ቁ4ሷ7ሶ3攱1'))return;dlg.close();if(opener)opener.focus({preventScroll:true});};
 back.addEventListener('click',closeEditor);cancel.addEventListener('click',closeEditor);
 dlg.addEventListener('cancel',e=>{e.preventDefault();closeEditor();});
 document.querySelectorAll('.ebtn').forEach(btn=>{
  btn.addEventListener('click',()=>{
   const d=JSON.parse(btn.getAttribute('data-item')||'{}');
   ttl.textContent='進捗更新：'+(d.label||'');
   for(const [k,v] of Object.entries(d)){const el=frm.elements.namedItem(k);if(el)el.value=v==null?'':String(v);}
   initial=snapshot();opener=btn;dlg.showModal();scrollBody.scrollTop=0;back.focus({preventScroll:true});
  });
 });
 frm.addEventListener('submit',async e=>{
  e.preventDefault();if(saving)return;saving=true;back.disabled=cancel.disabled=save.disabled=true;
  const fd=new FormData(frm),body={};
  for(const [k,v] of fd.entries())body[k]=v;
  try{const r=await fetch('/api/favorite-tracker',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(r.ok){dlg.close();location.reload();}else{alert('保存に失敗しました ('+r.status+')');}}catch{alert('通信に失敗しました。入力内容を保持しています。');}finally{saving=false;back.disabled=cancel.disabled=save.disabled=false;}
 });
})();
${investmentScenarioScript}</script>
</main></body></html>`;
}
