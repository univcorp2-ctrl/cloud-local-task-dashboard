import {describe,expect,it} from 'vitest';
import {JSDOM} from 'jsdom';
import {computeAutoSignal,verifyGrip,listTrackerItems,renderFavoriteTrackerPage,upsertTrackerItem} from '../favorite-tracker';
import {onRequestGet as trackerGet,onRequestPost as trackerPost} from '../../api/favorite-tracker';
import {onRequestPost as kanashinMcpPost} from '../../api/kanashin-mcp';

function mockTrackerDb(){
 const trackerRows:Record<string,unknown>[]=[];
 const joinedRows:Record<string,unknown>[]=[
  {
   fav_revision:3,fav_source_id:'terass_house:1',fav_source:'property',canonical_id:'ad:https://suumo.jp/tokyo/1',source_id:'terass_house:1',source:'property',label:'東京都羽村市戸建',fav_at:'2026-12-04T00:00:00Z',
   doc_req_status:'sent',doc_req_note:'送信済',relay_status:'email_sent',
   motozuke_json:JSON.stringify({company:'(株)東京ホーム',person:'担当A',drawing_url:'https://example.com/drawing.pdf',phone:'03-1111-2222',email:'info@tokyo.example'}),
   relay_board_url:'https://app.notion.com/p/board1',
   offer_tbl_status:'negotiating',offer_tbl_price:650,offer_conditions:'現金・現況有姿',
   grip_evidence_json:JSON.stringify([
    {result:'buy_offer_pdf_sent',direction:'out',at:'2026-12-03T02:00:00Z',ref:'https://mail.google.com/mail/u/?authuser=fixture%40example.test#all/1a123456789abcde'},
    {result:'buy_offer_received_first',direction:'in',at:'2026-12-03T03:00:00Z',ref:'https://mail.google.com/mail/u/?authuser=fixture%40example.test#all/1a123456789abcdf'}]),
   t_signal:'green',t_grip:'gripped',t_inv:'available',t_doc:'received',t_offer:'negotiating',t_offer_price:650,t_floor:680,
   t_price_note:'680万まで減額可と回答',t_rivals:0,t_rivals_note:'先行買付なし',t_deadline:'2099-01-01T00:00:00Z',t_deadline_note:'年内決済希望',
   t_email_status:'sent',t_email_to:'info@tokyo.example',
   p_name:'羽村市双葉町 戸建',p_address:'東京都羽村市双葉町3',p_pref:'東京都',p_station:'東福生駅',p_walk:8,p_price:780,p_yield:12.5,p_built:1985,p_structure:'木造',p_genre:'戸建',p_status:'active',p_url:'https://suumo.jp/tokyo/1',p_score:78.5,
  },
  {
   canonical_id:'ad:https://suumo.jp/kanagawa/2',source_id:'terass_house:2',source:'property',label:'横浜市南区大岡戸建',fav_at:'2026-12-04T00:00:00Z',
   doc_req_status:'hold',doc_req_note:'保留',relay_status:'relayed_to_ai',
   motozuke_json:JSON.stringify({company:'(株)WiseRoom',phone:'090-0000-0000',email:'a@wiseroom.example'}),
   p_name:'横浜市南区大岡 戸建',p_address:'神奈川県横浜市南区大岡1',p_pref:'神奈川県',p_station:'弘明寺駅',p_walk:11,p_price:890,p_yield:10.2,p_built:1992,p_structure:'鉄骨',p_genre:'戸建',p_status:'active',p_url:'https://suumo.jp/kanagawa/2',p_score:64.0,
   t_rivals:2,t_rivals_note:'先行2件',t_inv:'ended',
  },
 ];
 return {
  prepare(sql:string){
   const bound:{args:unknown[]}={args:[]};
   return {
    bind(...args:unknown[]){bound.args=args;return this},
    async all(){
     if(sql.includes('WITH targets AS'))return {success:true,results:joinedRows};
     if(sql.includes('FROM property_favorite_tracker WHERE canonical_id=?'))return {success:true,results:trackerRows.filter(x=>x.canonical_id===bound.args[0])};
     return {success:true,results:[]};
    },
    async first(){const r=await this.all();return r.results[0]??null},
    async run(){
     if(sql.includes('INSERT INTO property_favorite_tracker')){
      const rec={
       canonical_id:bound.args[0],source_id:bound.args[1],label:bound.args[2],signal:bound.args[3],
       grip_status:bound.args[4],inventory_status:bound.args[5],doc_status:bound.args[6],offer_status:bound.args[7],
       offer_price_man:bound.args[8],seller_floor_man:bound.args[9],price_negotiation_note:bound.args[10],
       rival_offers_count:bound.args[11],rival_offers_note:bound.args[12],deadline_at:bound.args[13],deadline_note:bound.args[14],
       updated_by:bound.args[21],updated_at:bound.args[22],
      };
      const idx=trackerRows.findIndex(x=>x.canonical_id===rec.canonical_id);
      if(idx>=0)trackerRows[idx]=rec;else trackerRows.push(rec);
     }
     return {success:true,meta:{changes:1}};
    },
   };
  },
 } as unknown as D1Database;
}

describe('favorite progress tracker page, API, and MCP tools',()=>{
 it('computes green/yellow/red signal and sorts items by score DESC',async()=>{
  expect(computeAutoSignal({inventory_status:'ended',grip_status:'closed',doc_status:'received',offer_status:'none',rival_offers_count:0,deadline_at:''})).toBe('red');
  expect(computeAutoSignal({inventory_status:'available',grip_status:'gripped',doc_status:'received',offer_status:'negotiating',rival_offers_count:0,deadline_at:'2099-01-01',verifiedFirst:true})).toBe('green');
  expect(computeAutoSignal({inventory_status:'available',grip_status:'checking',doc_status:'email_sent',offer_status:'none',rival_offers_count:1,deadline_at:'2099-01-01'})).toBe('yellow');

  const db=mockTrackerDb();
  const items=await listTrackerItems(db,{sort:'score'});
  expect(items.length).toBe(2);
  expect(items[0].score).toBe(78.5);
  expect(items[0].signal).toBe('green');
  expect(items[0].seller_floor_man).toBe(680);
  expect(items[1].score).toBe(64.0);
  expect(items[1].signal).toBe('red');

  const html=renderFavoriteTrackerPage(items,{signal:'',area:'all',hideEnded:false,sort:'score'});
  expect(html).toContain('お気に入り物件 進捗・買付・タイムリミット一覧表');
  expect(html).toContain('78.5点');
  expect(html).toContain('680万円');
  expect(html).toContain('東福生駅');
  expect(html).toContain('木造');
  expect(html).toContain('row-green');
  expect(html).toContain('row-red');
  const dom=new JSDOM(html,{runScripts:'dangerously'});
  const doc=dom.window.document;
  expect(doc.querySelector('thead .select-cell')).not.toBeNull();
  expect(doc.querySelector('.ttl a')?.getAttribute('href')).toBe('https://suumo.jp/tokyo/1');
  expect(doc.querySelector('.links a[href="https://example.com/drawing.pdf"]')).not.toBeNull();
  expect(doc.querySelector('.contact')?.textContent).toContain('担当A');
  expect(doc.querySelector('td[data-label="資料請求"]')).not.toBeNull();
  expect(doc.querySelector('td[data-label="他の買付"]')).not.toBeNull();
  const pick=doc.querySelector<HTMLInputElement>('.pick:not(:disabled)')!;
  expect(JSON.parse(pick.dataset.favorite!).expectedRevision).toBe(3);
  expect(doc.querySelectorAll('.pick:disabled')).toHaveLength(1);
  pick.click();
  expect(doc.getElementById('selected-count')?.textContent).toBe('1件選択');
  expect((doc.getElementById('remove-selected') as HTMLButtonElement).disabled).toBe(false);
  dom.window.close();

 });

 it('keeps closed history grey and links only verified latest mail and REINS contacts',async()=>{
  const row={canonical_id:'test',fav_selected:0,lc_state:'ended',lc_at:'2026-12-05T00:00:00Z',
   p_name:'試験物件',p_price:450,t_offer:'sent',t_offer_price:350,t_floor:400,t_mail_summary:'接道資料待ち',
   reins_raw:JSON.stringify({'元付会社':'試験REINS','元付電話':'03-1111-2222','元付担当者':'試験担当'}),
   reins_url:'https://picks-agent.terass.com/search/test/reins/123',
   lc_company:'掲載会社',mail_ref:'https://mail.google.com/mail/u/?authuser=fixture%40example.com#all/1a2435a262442125',
   mail_result:'返信あり',mail_at:'2026-12-04T21:00:00Z'};
  const db={prepare:()=>({bind:()=>({all:async()=>({success:true,results:[row]})})})} as unknown as D1Database;
  expect(await listTrackerItems(db,{view:'active'})).toEqual([]);
  const [x]=await listTrackerItems(db,{view:'closed'});
  expect(x.archived).toBe(true);
  expect(x.motozuke_company).toBe('試験REINS');
  expect(x.contact_person).toBe('試験担当');
  const doc=new JSDOM(renderFavoriteTrackerPage([x],{signal:'',area:'all',hideEnded:false,sort:'score',view:'closed'})).window.document;
  expect(doc.querySelector('.row-closed')?.textContent).toContain('掲載終了（成約未確認）');
  expect(doc.querySelector('.remove-one')).toBeNull();
  expect(doc.querySelector('.mail-link')?.getAttribute('href')).toContain('#all/1a2435a262442125');
  expect(doc.querySelector('details.comm')?.textContent).toContain('接道資料待ち');
  expect(doc.querySelector('details.comm')?.textContent).toContain('350万円');
 });

 it('keeps return and save controls outside the scrollable fields and closes without a write',async()=>{
  const items=await listTrackerItems(mockTrackerDb(),{sort:'score'});
  const dom=new JSDOM(renderFavoriteTrackerPage(items,{signal:'',area:'all',hideEnded:false,sort:'score'}),{runScripts:'dangerously',beforeParse(win){
   Object.defineProperty(win.HTMLDialogElement.prototype,'showModal',{value:function(){this.setAttribute('open','');}});
   Object.defineProperty(win.HTMLDialogElement.prototype,'close',{value:function(){this.removeAttribute('open');}});
  }});
  const d=dom.window.document,dialog=d.querySelector<HTMLDialogElement>('#ed')!;
  const trigger=d.querySelector<HTMLButtonElement>('.ebtn')!,back=d.querySelector<HTMLButtonElement>('#ed-back')!,cancel=d.querySelector<HTMLButtonElement>('#ec')!;
  const body=d.querySelector<HTMLElement>('.ed-body')!,field=d.querySelector<HTMLInputElement>('[name="offer_price_man"]')!;
  expect(back.closest('.ed-body')).toBeNull();
  expect(d.querySelector('.save')?.closest('.ed-body')).toBeNull();
  expect(back.type).toBe('button');
  trigger.click();expect(dialog.open).toBe(true);
  body.scrollTop=300;back.click();expect(dialog.open).toBe(false);
  trigger.click();expect(body.scrollTop).toBe(0);
  const before=field.value;field.value='999';
  dom.window.confirm=()=>false;back.click();expect(dialog.open).toBe(true);expect(field.value).toBe('999');
  dom.window.confirm=()=>true;cancel.click();expect(dialog.open).toBe(false);
  trigger.click();expect(field.value).toBe(before);
  dialog.dispatchEvent(new dom.window.Event('cancel',{cancelable:true}));expect(dialog.open).toBe(false);
  dom.window.close();
 });

 it('does not promote a send, an unverified ranking, or superseded first place',()=>{
  const p=(result:string,h:number,direction:string)=>({result,at:'2026-12-03T0'+h+':00:00Z',direction,ref:'https://mail.google.com/mail/u/?authuser=fixture%40example.test#all/1a123456789abcde'});
  const send=p('buy_offer_pdf_sent',1,'out'),receipt=p('buy_offer_received',2,'in'),first=p('buy_offer_rank_first',3,'in');
  expect(verifyGrip([{...send,ref:'https://mail.google.com/mail/u/0/#all/1a123456789abcde'}]).stage).toBe('unverified');
  expect(verifyGrip([send]).stage).toBe('sent');
  expect(verifyGrip([send,first]).stage).toBe('sent');
  expect(verifyGrip([send,receipt]).stage).toBe('received');
  expect(verifyGrip([send,receipt,first]).stage).toBe('first');
  expect(verifyGrip([send,receipt,first,p('buy_offer_rank_not_first',4,'in')]).stage).toBe('not_first');
  expect(verifyGrip([send,receipt,first,p('buy_offer_pdf_sent',4,'out')]).stage).toBe('sent');
  expect(computeAutoSignal({inventory_status:'available',grip_status:'gripped',doc_status:'received',offer_status:'accepted',rival_offers_count:0,deadline_at:''})).not.toBe('green');
 });
 it('supports owner API and kanashin-mcp property_tracker_list / property_tracker_update',async()=>{
  const db=mockTrackerDb();
  const ownerToken='fixture-owner-key-at-least-24-characters';
  const mcpToken='fixture-kanashin-mcp-token-at-least-32-chars';

  const getRes=await trackerGet({
   request:new Request('https://cloud-local-task-dashboard.pages.dev/api/favorite-tracker',{headers:{Authorization:'Bearer '+ownerToken}}),
   env:{TCC_ACCESS_TOKEN:ownerToken,HIRO_DATA:db},
  } as never);
  expect(getRes.status).toBe(200);
  const gData=await getRes.json() as {count:number};
  expect(gData.count).toBe(2);

  const postRes=await trackerPost({
   request:new Request('https://cloud-local-task-dashboard.pages.dev/api/favorite-tracker',{
    method:'POST',
    headers:{Authorization:'Bearer '+ownerToken,Origin:'https://cloud-local-task-dashboard.pages.dev','Content-Type':'application/json'},
    body:JSON.stringify({canonical_id:'ad:https://suumo.jp/tokyo/1',grip_status:'gripped',inventory_status:'available',doc_status:'received',offer_status:'negotiating',offer_price_man:650,seller_floor_man:680,rival_offers_count:1,deadline_at:'2026-12-10 17:00'}),
   }),
   env:{TCC_ACCESS_TOKEN:ownerToken,HIRO_DATA:db},
  } as never);
  expect(postRes.status).toBe(200);

  const saved=await upsertTrackerItem(db,{canonicalId:'ad:https://suumo.jp/kanagawa/2',inventoryStatus:'available',gripStatus:'gripped',docStatus:'received',offerStatus:'accepted',sellerFloorMan:750,rivalOffersCount:0,updatedBy:'muse'},'muse');
  expect(saved.signal).toBe('yellow');
  expect(saved.grip_status).toBe('checking');
  expect(saved.seller_floor_man).toBe(750);

  const mcpEnv={KANASHIN_MCP_TOKEN:mcpToken,TCC_STATE:{},HIRO_DATA:db};
  const mcpCall=(body:unknown)=>kanashinMcpPost({
   request:new Request('https://cloud-local-task-dashboard.pages.dev/api/kanashin-mcp',{
    method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+mcpToken},body:JSON.stringify(body),
   }),env:mcpEnv,
  } as never);

  const listRes=await mcpCall({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'property_tracker_list',arguments:{sort:'score'}}});
  expect(listRes.status).toBe(200);
  const listTxt=(await listRes.json() as {result:{content:{text:string}[]}}).result.content[0].text;
  expect(listTxt).toContain('羽村市双葉町 戸建');

  const updRes=await mcpCall({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'property_tracker_update',arguments:{canonicalId:'ad:https://suumo.jp/tokyo/1',sellerFloorMan:660,rivalOffersCount:0,updatedBy:'dots'}}});
  expect(updRes.status).toBe(200);
  const updTxt=(await updRes.json() as {result:{content:{text:string}[]}}).result.content[0].text;
  expect(updTxt).toContain('"seller_floor_man":660');
  expect(updTxt).toContain('"updated_by":"dots"');
 });
});
