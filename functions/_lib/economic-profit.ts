type Row=Record<string,unknown>;
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export const fields=[
 ['cf','年間税引後CF',false],['principal','年間元本返済',true],['value0','現在の時価',true],['value1','1年後の時価',true],
 ['cost0','現在の売却費用',true],['cost1','1年後の売却費用',true],['debt0','現在の残債',true],['debt1','1年後の残債',true],
 ['tax0','現在売却時の税額',true],['tax1','1年後売却時の税額',true],['book','会計上の税引後利益',false]
] as const;
// Annual CF is after debt service, actual capital expenditure and taxes, excluding financing flows.
// Debt balance must reconcile with principal paid (no new borrowing / refinancing in this model).
export function calculateEconomicProfit(x:Record<string,unknown>){
 const n=(k:string,positive=false)=>typeof x[k]==='number'&&Number.isFinite(x[k])&&(!positive||Number(x[k])>=0)?Number(x[k]):null;
 const cf=n('cf'),p=n('principal',true),v0=n('value0',true),v1=n('value1',true),c0=n('cost0',true),c1=n('cost1',true),d0=n('debt0',true),d1=n('debt1',true),t0=n('tax0',true),t1=n('tax1',true);
 const mismatch=d0!==null&&d1!==null&&p!==null&&Math.abs(d0-d1-p)>0.01;
 const delta=v0!==null&&v1!==null?v1-v0:null;
 const economic=cf!==null&&p!==null&&delta!==null&&!mismatch?cf+p+delta:null;
 const net0=v0!==null&&c0!==null&&d0!==null&&t0!==null?v0-c0-d0-t0:null;
 const net1=v1!==null&&c1!==null&&d1!==null&&t1!==null?v1-c1-d1-t1:null;
 const liquid=cf!==null&&net0!==null&&net1!==null&&!mismatch?cf+net1-net0:null;
 return {delta,economic,net0,net1,liquid,holdReturn:liquid!==null&&net0!==null&&net0>0?100*liquid/net0:null,book:n('book'),mismatch};
}
const money=(v:number|null)=>v===null?'調査中':v.toLocaleString('ja-JP',{maximumFractionDigits:2})+'万円';
const metrics=[['economic','年間経済的利益'],['liquid','年間換金ベース利益'],['net0','今売る税後手取'],['net1','1年後の売却手取'],['delta','年間時価変動'],['book','会計上の税引後利益'],['holdReturn','保有継続リターン（税後換金資本比）']] as const;
export function renderEconomicProfit(row:Row={},expanded=false){
 const raw=row.economic_profit;
 const x=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw as Row:{};
 const liq=['A','B','C'].includes(String(x.liquidity))?String(x.liquidity):'調査中';
 let evidence='';try{const u=new URL(String(x.evidence_url));if(u.protocol==='https:'&&!u.username&&!u.password)evidence='<a href="'+esc(u.href)+'" target="_blank" rel="noopener noreferrer">算定根拠</a>'}catch{}
 // A saved figure is not a verified figure unless it has provenance, date and review status.
 const verified=!!evidence&&x.review_status==='verified'&&typeof x.as_of==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x.as_of);
 if(!verified&&!expanded)return '<details data-economic-profit data-profit-lazy><summary>純資産増加・保有／売却分析（未確認）</summary></details>';
 const r=calculateEconomicProfit(verified?x:{});
 const stat=verified?'根拠付き保存値（将来価格は予測）':'必要データ未確認・実績値なし';
 const kpis='<div class="kpis">'+metrics.map(([key,label])=>'<div><span>'+esc(label)+'</span><b data-profit-result="'+key+'">'+(key==='holdReturn'?(r.holdReturn===null?'調査中':r.holdReturn.toFixed(2)+'%'):money(r[key]))+'</b></div>').join('')+'</div>';
 const inputs=fields.map(([key,label,nonnegative])=>'<label>'+esc(label)+'（万円）<input type="number" step="any" '+(nonnegative?'min="0" ':'')+'data-profit-input="'+key+'" value="'+(verified&&typeof x[key]==='number'&&Number.isFinite(x[key])?esc(x[key]):'')+'" placeholder="未入力"></label>').join('');
 return '<details data-economic-profit><summary>純資産増加・保有／売却分析</summary><p class="sub" data-profit-status>'+stat+'</p><p>流動性：'+(verified?esc(liq):'調査中')+' ／ A 成約・買主裏付けあり、B 限定的、C 低流動性。'+(verified?' '+evidence+' '+esc(x.as_of):'')+'</p>'+kpis+'<p class="sub" data-profit-warning>'+(r.mismatch?'残債と元本返済の不整合。':'')+'</p><details><summary>試算条件を入力（保存・買付なし）</summary><p class="sub">都心RCは正常化NOIと市場利回り、地方築古は成約・土地換金価値・買取査定から時価を入力。売出価格を時価に自動転用しません。空欄を0扱いしません。借換・追加借入なしの1年モデル。</p><div class="grid">'+inputs+'</div><p>CF＋元本返済＋時価増減。換金ベースはCF＋期末売却手取−期首売却手取。売却不能時は確定評価不可。</p></details></details>';
}
// Delegate to document so pagination and dynamically loaded favorite cards work.
export const economicProfitClientScript=String.raw`
document.addEventListener('toggle',event=>{
 const panel=event.target;if(!panel.matches?.('[data-profit-lazy]')||!panel.open)return;
 panel.removeAttribute('data-profit-lazy');panel.innerHTML=economicProfitBlankContent;
},true);
document.addEventListener('input',event=>{
 const field=event.target;if(!field.matches?.('[data-profit-input]'))return;
 const panel=field.closest('[data-economic-profit]');if(!panel)return;
 const x={};for(const input of panel.querySelectorAll('[data-profit-input]')){if(input.value.trim()!==''&&input.validity.valid&&Number.isFinite(Number(input.value)))x[input.dataset.profitInput]=Number(input.value)}
 const result=calculateEconomicProfitClient(x);
 panel.querySelector('[data-profit-status]').textContent='手入力による仮定試算・未保存・正式推薦ではない';
 for(const el of panel.querySelectorAll('[data-profit-result]')){const key=el.dataset.profitResult,v=result[key];el.textContent=v===null?'調査中':key==='holdReturn'?v.toFixed(2)+'%':v.toLocaleString('ja-JP',{maximumFractionDigits:2})+'万円'}
 panel.querySelector('[data-profit-warning]').textContent=result.mismatch?'残債の減少と元本返済が不一致。借換等を除いた条件に修正してください。':'';
});
`;
export const economicProfitScript='const calculateEconomicProfitClient='+calculateEconomicProfit.toString()+';\nconst economicProfitBlankContent='+JSON.stringify(renderEconomicProfit({},true).replace(/^<details data-economic-profit>|<\/details>$/g,''))+';\n'+economicProfitClientScript;
