export const propertyFeedbackStyle='.property-feedback{margin:10px 0;border:1px solid #bfd2c9;border-radius:8px;padding:5px 10px}.property-feedback summary{cursor:pointer;min-height:44px;align-content:center;font-weight:650}.property-feedback textarea{width:100%;font:inherit;resize:vertical;min-height:80px}.property-feedback label{display:block}.property-feedback form{display:grid;gap:8px}.property-feedback li{padding:5px 0;white-space:pre-wrap;overflow-wrap:anywhere}';
export const propertyFeedbackForm=(scope:'property'|'list')=>'<details class="property-feedback" data-property-feedback="'+scope+'"><summary>'+(scope==='list'?'この検索条件へのコメント・AI指示':'コメント・AI指示')+'</summary><form><label>種類 <select name="kind"><option value="comment">自分用コメント</option><option value="instruction">AIへの調査指示</option></select></label><label hidden>担当希望 <select name="agent"><option value="dot">Dot</option><option value="codex">Codex</option><option value="antigravity">Antigravity</option><option value="muse">Muse</option></select></label><label>内容<textarea name="body" maxlength="2000" minlength="1" required placeholder="例：接道の根拠と駅徒歩を確認"></textarea></label>'+(scope==='list'?'<small>現在の検索条件を記録します。個別物件への一括送信ではありません。</small>':'')+'<small>AI指示の受付と実行は別です。メール・買付・契約を送る機能ではありません。</small><button type="submit">保存</button></form><p role="status" aria-live="polite"></p><ul aria-label="保存履歴"></ul></details>';
export const propertyFeedbackScript=String.raw`(()=>{
const path='/api/property-feedback', inflight=new WeakMap();
const agents={dot:'Dot',codex:'Codex',antigravity:'Antigravity',muse:'Muse'};
const states={saved:'保存済み',queued:'受付済み・実行未確認',running:'実行中',completed:'実行済み',held:'保留',failed:'失敗'};
function scope(box){
 if(box.dataset.propertyFeedback==='list'){
  const url=new URLSearchParams(location.search);
  for(const key of ['page','fragment','favorites','detailSource','detailId','register'])url.delete(key);
  return {scope:'list',filters:url.toString()};
 }
 const row=box.closest('[data-key]'), fav=row?.querySelector('[data-fav]');
 if(fav)return {scope:'property',key:fav.dataset.fav,id:fav.dataset.sourceId||fav.dataset.legacyFav||fav.dataset.fav,source:fav.dataset.source||'archive'};
 if(row?.dataset.feedbackId)return {scope:'property',key:row.dataset.key,id:row.dataset.feedbackId,source:'property'};
 return null;
}
function output(box,message){box.querySelector('[role=status]').textContent=message}
function list(box,rows){
 const ul=box.querySelector('ul');ul.replaceChildren();
 for(const row of rows){const li=document.createElement('li');const who=row.kind==='instruction'?'AI指示 ('+(agents[row.agent]||'担当未確認')+')':'コメント';li.textContent=who+'・'+(states[row.status]||'状態未確認')+'｜'+new Date(row.created_at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})+' JST\n'+row.body;ul.append(li)}
}
async function refresh(box){
 const args=scope(box);if(!args){output(box,'物件IDを確認できません。再読み込みしてください。');return}
 try{const response=await fetch(path+'?'+new URLSearchParams(args),{cache:'no-store',credentials:'same-origin'});if(!response.ok)throw Error();const payload=await response.json();list(box,payload.items||[])}
 catch{output(box,'履歴を取得できませんでした。閉じて開き直すと再確認できます。')}
}
document.addEventListener('toggle',e=>{
 const box=e.target;if(box.matches?.('[data-property-feedback]')&&box.open)void refresh(box);
},true);
document.addEventListener('change',e=>{
 if(e.target.name!=='kind')return;const box=e.target.closest('[data-property-feedback]');if(box)box.querySelector('select[name=agent]').parentElement.hidden=e.target.value!=='instruction';
});
document.addEventListener('submit',async e=>{
 const form=e.target,box=form.closest?.('[data-property-feedback]');if(!box)return;e.preventDefault();
 const button=form.querySelector('button');if(button.disabled)return;
 const current=scope(box);if(!current){output(box,'物件IDを確認できません。再読み込みしてください。');return}
 const f=new FormData(form), args={...current,kind:f.get('kind'),agent:f.get('agent'),body:String(f.get('body')||'').trim()};
 if(!args.body)return;
 const sig=JSON.stringify(args), previous=inflight.get(form), requestId=previous?.sig===sig?previous.requestId:crypto.randomUUID();
 inflight.set(form,{sig,requestId});button.disabled=true;output(box,'保存中…');
 try{
  const r=await fetch(path,{method:'POST',cache:'no-store',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({...args,requestId})});
  if(!r.ok)throw Error();
  const payload=await r.json();if(payload.item?.request_id!==requestId)throw Error();
  form.querySelector('textarea').value='';inflight.delete(form);
  output(box,args.kind==='comment'?'コメントを保存しました。':'指示を受け付けました。AIの実行はまだ確認されていません。');
  await refresh(box);
 }catch{output(box,'保存を確認できませんでした。入力は残っています。再試行しても同じ内容は重複登録しません。')}
 finally{button.disabled=false}
});
})();`;
