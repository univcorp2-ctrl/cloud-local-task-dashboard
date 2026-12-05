/** Local, editable loan scenario. Inputs are in 万円, no personal financial statements in the page script. */
export function financingScenario(price:number, fees:number, noi:number|null, reserve:number, rate:number, years:number, over:boolean){
 if(![price,fees,reserve,rate,years].every(Number.isFinite)||price<=0||fees<0||reserve<0||rate<0||rate>35||!Number.isInteger(years)||years<1||years>40)return null;
 const limit=price+(over?fees:0),cash=over?0:fees,n=12*years,r=rate/1200;
 const payment=r?limit*r/(-Math.expm1(-n*Math.log1p(r))):limit/n;
 let balance=limit,interest=0;
 for(let i=0;i<12;i++){const monthlyInterest=balance*r;interest+=monthlyInterest;balance-=payment-monthlyInterest;}
 const debtService=payment*12,income=noi!==null&&Number.isFinite(noi)?noi:null;
 const residual=income===null?null:income-debtService-reserve;
 return {limit,cash,debtService,interest,dscr:income===null?null:income/debtService,icr:income===null||!interest?null:income/interest,residual,residualRate:residual===null?null:100*residual/price};
}
const esc=(s:unknown)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function renderInvestmentScenario(price:unknown,built:unknown,structure:unknown){
 const p=Number(price),v=Number.isFinite(p)&&p>0?p:'';
 const year=Number(built),age=(new Date()).getUTCFullYear()-year;
 const long=year>1900&&age>=0&&age<=2&&/木造/.test(String(structure??''));
 return '<details class="investment-scenario"><summary>分析</summary><div class="investment-inner">'+
 '<p>買値・費用は万円。元利均等、初年度、税引前。試算は金融機関の承認ではありません。</p>'+
 '<div class="investment-fields"><label>買値<input type="number" min="1" step="any" data-inv="price" value="'+esc(v)+'"></label>'+
 '<label>取得諸費用<input type="number" min="0" step="any" data-inv="fees" value="'+esc(v===''?'':Math.round(v*8)/100)+'"></label>'+
 '<label>年間NOI<input type="number" step="any" data-inv="noi" placeholder="実効賃料−運営費"></label>'+
 '<label>年間の追加修繕積立<input type="number" min="0" step="any" data-inv="reserve" value="0"></label>'+
 '<label>年利（%）<input type="number" min="0" max="35" step="any" data-inv="rate" value="5.45"></label></div>'+
 '<p class="sub">諸費用8%・追加修繕積立0は仮置き。NOIは空室・管理・固都税・通常修繕等を引いた額で、諸費用とは別です。決算書の数字は法人と対象期を確認できる場合だけ採用し、未確認のため自動入力しません。</p>'+
 '<p><b>融資打診候補（未審査）</b>：<a href="https://www.shizuokabank.co.jp/pdf.php?id=5259" target="_blank" rel="noopener noreferrer">静岡銀行・アパートローン</a>（築年・用途と法人可否は個別照会、適用金利は未確認）。'+
 '<a href="https://www.fundex.co.jp/business/investment/" target="_blank" rel="noopener noreferrer">セゾンファンデックス・法人向け</a>（ノンバンク）。'+
 '12月実行分の参考試算4.65〜5.45%＝<a href="https://www.mizuhobank.co.jp/release/pdf/20260616release_jp.pdf" target="_blank" rel="noopener noreferrer">9月末の短プラ2.375%</a>＋公表加算幅2.275〜3.075%。基準日2026/12/05。実行時の金利・期間、借主と物件の適格性は個別確認。6.45%の金利上昇ケースも表示。</p>'+
 '<p>'+ (long?'新築・築浅木造は30年も比較（期間確約なし）。':'築古・残存期間未確認は10年・15年で比較。')+
 ' オーバーローンは諸費用全額を借りられた仮定です。予備資金は別途必要です。</p>'+
 '<div class="investment-output" data-years="'+(long?'10,15,30':'10,15')+'" aria-live="polite"></div></div></details>';
}
export const investmentScenarioScript='const financingScenarioClient='+financingScenario.toString()+';\n'+String.raw`
(()=>{
 const money=v=>v===null?'未確認':v.toLocaleString('ja-JP',{maximumFractionDigits:2})+'万円';
 const ratio=v=>v===null?'未確認':v.toFixed(2)+'倍';
 const draw=box=>{
  const output=box.querySelector('.investment-output');if(!output)return;
  const input=k=>{const x=box.querySelector('[data-inv="'+k+'"]');return x&&x.value.trim()&&x.validity.valid?Number(x.value):null};
  const price=input('price'),fees=input('fees'),noi=input('noi'),reserve=input('reserve'),rate=input('rate');
  output.replaceChildren();
  if([price,fees,reserve,rate].some(x=>x===null)){output.textContent='買値・諸費用・修繕積立・金利を入力してください。';return;}
  for(const y of output.dataset.years.split(',').map(Number))for(const stress of [0,1])for(const over of [false,true]){
   const model=financingScenarioClient(price,fees,noi,reserve,rate+stress,y,over);if(!model)continue;
   const line=document.createElement('p');line.textContent=y+'年・'+(rate+stress).toFixed(2)+'%'+(stress?'（+1%）':'')+'・'+(over?'諸費用込み':'全額融資')+'：年間返済 '+money(model.debtService)+'／手残り '+money(model.residual)+(model.residualRate===null?'':'（買値比 '+model.residualRate.toFixed(2)+'%）')+'／DSCR '+ratio(model.dscr)+'／ICR '+ratio(model.icr)+'／取得時現金 '+money(model.cash);
   if(model.residual!==null&&model.residual<0)line.className='investment-negative'; output.append(line);
  }
 };
 document.addEventListener('toggle',e=>{if(e.target.matches?.('.investment-scenario')&&e.target.open)draw(e.target);},true);
 document.addEventListener('input',e=>{const box=e.target.closest?.('.investment-scenario');if(box)draw(box);});
})();
`;
export const investmentScenarioStyle=`.investment-scenario>summary{display:inline-block;font-size:12px;font-weight:650;padding:4px 9px;border:1px solid #bdd0cc;border-radius:6px;cursor:pointer;background:#f7faf9}.investment-inner{padding:8px;border:1px solid #d5dfdc;background:#fff;overflow-wrap:anywhere}.investment-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(115px,1fr));gap:6px}.investment-fields label{display:grid;font-size:12px;gap:2px}.investment-fields input{min-width:0;width:100%;padding:5px}.investment-output p{border-bottom:1px solid #ddd;padding:3px 0;margin:0;font-size:12px}.investment-negative{color:#a32828}`;
