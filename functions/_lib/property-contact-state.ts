/** Read-only projection of existing evidence. No mailbox completeness or send permission implied. */
type Row=Record<string,unknown>;
const str=(x:unknown)=>typeof x==='string'?x:'';

export function directContactRef(row:Row):string {
 try {
  const u=new URL(str(row.thread_ref));
  if(u.protocol!=='https:'||u.username||u.password||u.port)return '';
  if(u.hostname==='www.rakumachi.jp'&&/^\/message\/\d+\/?$/.test(u.pathname))return u.origin+u.pathname;
  if(u.hostname==='www.kenbiya.com'&&/^\/request\/\d+\/[a-z0-9]+\/?$/i.test(u.pathname))return u.origin+u.pathname;
  if(u.hostname!=='mail.google.com')return '';
  const path=u.pathname.match(/^\/mail\/(?:u\/([^/]*)\/?)?$/);
  if(!path||u.searchParams.getAll('authuser').length>1)return '';
  const pathAccount=decodeURIComponent(path[1]||'');
  const queryAccount=u.searchParams.get('authuser')||'';
  // Numeric account indexes depend on browser login order and cannot establish ownership.
  const email=/^[A-Za-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
  if(pathAccount&&!email.test(pathAccount))return '';
  if(queryAccount&&!email.test(queryAccount))return '';
  if(pathAccount&&queryAccount&&pathAccount.toLowerCase()!==queryAccount.toLowerCase())return '';
  const account=queryAccount||pathAccount;
  if(!account)return '';
  const match=u.hash.match(/^#(?:all|inbox|sent|spam|trash)\/([a-f0-9]{12,32}|(?:thread|msg)-f:\d{1,20})$/i);
  if(!match)return '';
  const id=match[1].includes(':')?BigInt(match[1].split(':')[1]).toString(16):match[1];
  return /^[a-f0-9]{12,32}$/i.test(id)?'https://mail.google.com/mail/u/?authuser='+encodeURIComponent(account)+'#all/'+id:'';
 } catch {return ''}
}

/** Accept actual calendar dates, SQL UTC timestamps and explicitly zoned ISO timestamps. */
function timestamp(value:unknown):number|null {
 const s=str(value);
 if(!/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(s))return null;
 const date=Date.parse(s.slice(0,10)+'T00:00:00Z');
 if(!Number.isFinite(date)||new Date(date).toISOString().slice(0,10)!==s.slice(0,10))return null;
 const n=Date.parse(s.length===10?s+'T00:00:00Z':s.replace(' ','T')+(/(?:Z|[+-]\d{2}:\d{2})$/.test(s)?'':'Z'));
 return Number.isFinite(n)?n:null;
}
const verified=(r:Row)=>['gmail_message_read','media_message_read'].includes(str(r.evidence_kind));
const sent=(r:Row)=>verified(r)&&r.direction==='out'&&r.result==='sent';
const docs=(r:Row)=>verified(r)&&r.direction==='in'&&['docs_received','資料受領'].includes(str(r.result));
const replied=(r:Row)=>verified(r)&&r.direction==='in'&&['replied','返信あり','docs_received','資料受領'].includes(str(r.result));
const at=(r:Row)=>str(r.event_at)||str(r.sent_at);

export function contactState(events:Row[],now=new Date()) {
 const rows=[...events].sort((a,b)=>(timestamp(at(b))??-Infinity)-(timestamp(at(a))??-Infinity));
 // A later send does not clear a suppression or uncertain-send record. Reconciliation is separate.
 const uncertain=rows.find(r=>/^(uncertain|uncertain_send|send_uncertain)$/.test(str(r.result)));
 const bounce=rows.find(r=>/^(bounce|bounced|delivery_delayed)$/.test(str(r.result)));
 const hold=rows.find(r=>/^(hold|no_contact|do_not_contact|declined|sold|listing_ended|見送り|掲載終了|成約済)$/.test(str(r.result)));
 // Received documents/replies remain actionable even if someone subsequently sent again.
 const latest=rows.find(docs)||rows.find(replied)||rows.find(sent);
 const current=uncertain||bounce||hold||latest;
 const requestStatus=uncertain?'uncertain':bounce?'bounce':hold?'hold':latest?(docs(latest)?'docs_received':replied(latest)?'replied':'sent_waiting_reply'):'unverified';
 const labels:Record<string,string>={unverified:'未照合（未送信とは断定しない）',uncertain:'送信不明・照合まで停止',bounce:'配信エラー・停止',hold:'保留・連絡停止',docs_received:'資料受領の原証記録あり',replied:'返信の原証記録あり',sent_waiting_reply:'送信原証あり・返信記録未確認'};
 const scheduled=rows.find(r=>str(r.next_follow));
 const due=scheduled&&timestamp(scheduled.next_follow)!==null?str(scheduled.next_follow):null;
 const todayJst=new Date(now.getTime()+9*3600000).toISOString().slice(0,10);
 const followupStatus=['uncertain','bounce','hold','docs_received','replied'].includes(requestStatus)?'hold':requestStatus==='unverified'||!due?'unverified':due.slice(0,10)<todayJst?'followup_due':'scheduled';
 const latestTime=(predicate:(r:Row)=>boolean)=>rows.find(r=>predicate(r)&&timestamp(at(r))!==null);
 const lastSent=latestTime(sent),lastReply=latestTime(replied);
 const currentTime=current?timestamp(at(current)):null;
 return {
  requestStatus,requestLabel:labels[requestStatus],followupStatus,
  followupLabel:followupStatus==='hold'?'停止・原証と当方の次行動を確認':followupStatus==='followup_due'?'期限超過・照合が必要（送信許可ではない）':followupStatus==='scheduled'?'台帳予定あり（送信許可ではない）':'予定・送信条件は未確認',
  lastCheckedAt:null, // updated_at is ingestion time, never proof of cross-account mailbox checks.
  lastSentAt:lastSent?at(lastSent):null,lastRepliedAt:lastReply?at(lastReply):null,
  ageDays:currentTime===null?null:Math.max(0,Math.floor((now.getTime()-currentTime)/86400000)),
  nextActionAt:due,responsibleAI:current?str(current.ai)||null:null,
  evidenceRecordId:current?str(current.record_id)||null:null,
  scope:'exact_listing_url_ledger_only; company_and_cross_account_reconciliation_unverified',
 };
}
