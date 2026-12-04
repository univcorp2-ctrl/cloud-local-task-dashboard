import {describe,expect,it} from 'vitest';
import {unzipSync,strFromU8} from 'fflate';
import {onRequestGet as exportGet} from '../../api/property-export';
import {onRequestGet as offersGet,onRequestPost as offersPost} from '../../api/property-offers';
import {onRequestPost as kanashinMcpPost} from '../../api/kanashin-mcp';
import {renderUnified} from '../unified-property-render';

function mockDb(tables:{favorites?:unknown[];properties?:unknown[];offers?:unknown[];relays?:unknown[]}){
 const offers=(tables.offers??[]) as Record<string,unknown>[];
 const relays=(tables.relays??[]) as Record<string,unknown>[];
 const favorites=(tables.favorites??[]) as Record<string,unknown>[];
 const properties=(tables.properties??[]) as Record<string,unknown>[];
 return {
  prepare(sql:string){
   const bound:{args:unknown[]}={args:[]};
   return {
    bind(...args:unknown[]){bound.args=args;return this},
    async all(){
     if(sql.includes('FROM property_favorites'))return {success:true,results:favorites};
     if(sql.includes('FROM property_relay_queue'))return {success:true,results:relays};
     if(sql.includes('FROM property_purchase_offers WHERE offer_id=?'))return {success:true,results:offers.filter(o=>o.offer_id===bound.args[0])};
     if(sql.includes('FROM property_purchase_offers WHERE canonical_id=?'))return {success:true,results:offers.filter(o=>o.canonical_id===bound.args[0])};
     if(sql.includes('FROM property_purchase_offers'))return {success:true,results:offers};
     if(sql.includes('FROM supply_companies'))return {success:true,results:[]};
     if(sql.includes('FROM properties p WHERE p.property_id>?')){
      const cur=String(bound.args[0]??'');
      return {success:true,results:properties.filter(p=>String(p.property_id)>cur)};
     }
     if(sql.includes('v_property_identity')||sql.includes('FROM properties')){
      const id=String(bound.args[0]??'');
      const hit=properties.find(p=>p.property_id===id);
      return {success:true,results:hit?[{...hit,id:hit.property_id,canonical_id:'ad:'+hit.source_url,retired_alias:0}]:[]};
     }
     return {success:true,results:[]};
    },
    async first(){
     const r=await this.all();
     return r.results[0]??null;
    },
    async run(){
     if(sql.startsWith('INSERT INTO property_purchase_offers')){
      offers.push({
       offer_id:bound.args[0],canonical_id:bound.args[1],source_id:bound.args[2],
       source:bound.args[3],label:bound.args[4],offer_price_man:bound.args[5],
       financing:bound.args[6],conditions:bound.args[7],status:bound.args[8],
       owner_approved_at:bound.args[9]==='owner_requested'?bound.args[10]:null,
       updated_at:bound.args[11],
      });
      return {success:true,meta:{changes:1}};
     }
     if(sql.startsWith('UPDATE property_purchase_offers')){
      const targetId=bound.args[7];
      const expectedStatus=bound.args[8];
      const expectedUpdated=bound.args[9];
      const row=offers.find(o=>o.offer_id===targetId&&String(o.status)===String(expectedStatus)&&String(o.updated_at??'')===String(expectedUpdated));
      if(!row)return {success:true,meta:{changes:0}};
      row.offer_price_man=bound.args[0];
      row.financing=bound.args[1];
      row.conditions=bound.args[2];
      row.status=bound.args[3];
      if(bound.args[4]==='owner_requested')row.owner_approved_at=bound.args[5];
      row.updated_at=bound.args[6];
      return {success:true,meta:{changes:1}};
     }
     return {success:true,meta:{changes:1}};
    },
   };
  },
 } as unknown as D1Database;
}

describe('property offers and motozuke contact export',()=>{
 it('renders motozuke bar, contact export link, and offer controls',()=>{
  const html=renderUnified(
   {bank:'all',area:'all',page:1,mode:'inventory',q:'',source:'all',genre:'戸建',structure:'',sort:'score',scored:'all',maxPrice:1000},
   {total:1,limit:25,rows:[{
    id:'terass_house:house:reins:1001',source:'terass_house',name:'テスト戸建',address:'東京都羽村市双葉町3',
    price_man:780,genre:'戸建',last_seen:'2026-12-04',
    raw_json:JSON.stringify({'掲載会社商号':'東宝ハウス立川','取引態様':'一般','元付電話':'042-524-8896','販売図面有無':'あり'}),
   }]},
   [],
  );
  expect(html).toContain('元付連絡先：');
  expect(html).toContain('東宝ハウス立川');
  expect(html).toContain('042-524-8896');
  expect(html).toContain('/api/property-export?scope=contacts&amp;genre=%E6%88%B8%E5%BB%BA&amp;maxPrice=1000');
  expect(html).toContain('id="offers-only"');
  expect(html).toContain('📝 買付依頼（GO）');
 });

 it('creates owner-approved purchase offer and exports motozuke contacts xlsx',async()=>{
  const db=mockDb({
   properties:[{
    property_id:'terass_house:house:reins:1001',source:'terass_house',name:'テスト戸建',
    address:'東京都羽村市双葉町3',genre:'戸建',price_man:780,status:'active',
    source_url:'https://suumo.jp/chukoikkodate/tokyo/sc_hamura/nc_21695128/',
    co_name:'東宝ハウス立川',co_tx:'一般',co_phone:'042-524-8896',co_email:'info@example.jp',co_drawing:'あり',
    raw_json:JSON.stringify({'掲載会社商号':'東宝ハウス立川','取引態様':'一般','元付電話':'042-524-8896','元付メール':'info@example.jp'}),
   }],
   favorites:[{
    favorite_key:'ad:https://suumo.jp/chukoikkodate/tokyo/sc_hamura/nc_21695128/',
    source_id:'terass_house:house:reins:1001',source:'property',label:'テスト戸建',selected:1,
    document_request_status:'hold',document_request_note:'【自動リレー済】',
   }],
   relays:[{
    relay_id:'favorite_doc_request:1',kind:'favorite_doc_request',
    canonical_id:'ad:https://suumo.jp/chukoikkodate/tokyo/sc_hamura/nc_21695128/',
    source_id:'terass_house:house:reins:1001',label:'テスト戸建',status:'relayed_to_ai',
    motozuke_json:JSON.stringify({company:'東宝ハウス立川',phone:'042-524-8896'}),
    notion_board_url:'https://app.notion.com/p/test',
   }],
  });
  const token='fixture-owner-key-at-least-24-characters';
  const env={TCC_ACCESS_TOKEN:token,HIRO_DATA:db};
  const postReq=new Request('https://cloud-local-task-dashboard.pages.dev/api/property-offers',{
   method:'POST',
   headers:{Authorization:'Bearer '+token,Origin:'https://cloud-local-task-dashboard.pages.dev','Content-Type':'application/json'},
   body:JSON.stringify({key:'ad:https://suumo.jp/chukoikkodate/tokyo/sc_hamura/nc_21695128/',id:'terass_house:house:reins:1001',source:'property',offerPriceMan:650,financing:'現金',conditions:'現況有姿'}),
  });
  const postRes=await offersPost({request:postReq,env} as never);
  expect(postRes.status).toBe(201);
  const posted=await postRes.json() as {offer:{status:string;offer_price_man:number}};
  expect(posted.offer.status).toBe('owner_requested');
  expect(posted.offer.offer_price_man).toBe(650);

  const getRes=await offersGet({request:new Request('https://cloud-local-task-dashboard.pages.dev/api/property-offers',{headers:{Authorization:'Bearer '+token}}),env} as never);
  expect(getRes.status).toBe(200);
  const list=await getRes.json() as {offers:unknown[];relays:unknown[]};
  expect(list.offers.length).toBe(1);
  expect(list.relays.length).toBe(1);

  const expRes=await exportGet({request:new Request('https://cloud-local-task-dashboard.pages.dev/api/property-export?scope=contacts&genre=%E6%88%B8%E5%BB%BA&maxPrice=1000',{headers:{Authorization:'Bearer '+token}}),env} as never);
  expect(expRes.status).toBe(200);
  const bytes=new Uint8Array(await expRes.arrayBuffer());
  const files=unzipSync(bytes);
  const xml=Object.values(files).map(v=>strFromU8(v)).join('\n');
  expect(xml).toContain('元付会社名');
  expect(xml).toContain('東宝ハウス立川');
  expect(xml).toContain('042-524-8896');
  expect(xml).toContain('owner_requested');
 });

 it('exposes read-only favorites, offers, and evidence tools on existing kanashin-mcp',async()=>{
  const token='fixture-kanashin-mcp-token-at-least-32-chars';
  const db=mockDb({
   favorites:[{favorite_key:'ad:https://example.test/1',source_id:'terass_house:1',source:'property',label:'テスト戸建',selected:1,document_request_status:'hold',relay_status:'relayed_to_ai'}],
   offers:[{offer_id:'offer:1',canonical_id:'ad:https://example.test/1',label:'テスト戸建',offer_price_man:600,status:'owner_requested'}],
   relays:[{relay_id:'favorite_doc_request:1',kind:'favorite_doc_request',canonical_id:'ad:https://example.test/1',status:'relayed_to_ai'}],
  });
  const env={KANASHIN_MCP_TOKEN:token,TCC_STATE:{},HIRO_DATA:db};
  const rpcCall=(body:unknown,auth=true)=>kanashinMcpPost({
   request:new Request('https://cloud-local-task-dashboard.pages.dev/api/kanashin-mcp',{
    method:'POST',
    headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+token}:{})},
    body:JSON.stringify(body),
   }),
   env,
  } as never);

  const unauth=await rpcCall({jsonrpc:'2.0',id:0,method:'tools/list'},false);
  expect(unauth.status).toBe(401);

  const listRes=await rpcCall({jsonrpc:'2.0',id:1,method:'tools/list'});
  expect(listRes.status).toBe(200);
  const listed=await listRes.json() as {result:{tools:{name:string}[]}};
  const names=listed.result.tools.map(t=>t.name);
  expect(names).toContain('property_favorites_list');
  expect(names).toContain('property_offers_list');
  expect(names).toContain('property_evidence_list');

  const favRes=await rpcCall({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'property_favorites_list',arguments:{limit:10}}});
  const favData=await favRes.json() as {result:{content:{text:string}[]}};
  expect(favData.result.content[0].text).toContain('テスト戸建');

  const offRes=await rpcCall({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'property_offers_list',arguments:{limit:10}}});
  const offData=await offRes.json() as {result:{content:{text:string}[]}};
  expect(offData.result.content[0].text).toContain('owner_requested');
 });

 it('enforces offer concurrency, protects sent offers, and supports explicit field clearing',async()=>{
  const token='fixture-owner-key-at-least-24-characters';
  const baseProp={
   property_id:'terass_house:house:reins:2002',source:'terass_house',name:'テスト戸建2',
   address:'埼玉県さいたま市大宮区1',pref:'埼玉県',genre:'HOUSE_RESIDENTIAL',price_man:850,status:'active',
   source_url:'https://suumo.jp/chukoikkodate/saitama/sc_saitama/nc_9999/',
   co_notion:{'元付会社':'埼玉ホーム','元付電話':'048-000-1111'},
   raw_json:JSON.stringify({notion:{'元付会社':'埼玉ホーム','元付電話':'048-000-1111'}}),
  };
  const db=mockDb({
   properties:[baseProp],
   offers:[{
    offer_id:'offer:existing',canonical_id:'ad:'+baseProp.source_url,source_id:baseProp.property_id,
    source:'property',label:baseProp.name,offer_price_man:700,financing:'融資',conditions:'融資特約',
    status:'owner_requested',owner_approved_at:'2026-12-04T00:00:00Z',updated_at:'2026-12-04T00:00:00Z',
   }],
  });
  const env={TCC_ACCESS_TOKEN:token,HIRO_DATA:db};
  const post=(body:unknown)=>offersPost({
   request:new Request('https://cloud-local-task-dashboard.pages.dev/api/property-offers',{
    method:'POST',
    headers:{Authorization:'Bearer '+token,Origin:'https://cloud-local-task-dashboard.pages.dev','Content-Type':'application/json'},
    body:JSON.stringify(body),
   }),
   env,
  } as never);

  const conflictRes=await post({key:'ad:'+baseProp.source_url,id:baseProp.property_id,source:'property',offerPriceMan:720,expectedUpdatedAt:'2026-12-01T00:00:00Z'});
  expect(conflictRes.status).toBe(409);

  const clearRes=await post({key:'ad:'+baseProp.source_url,id:baseProp.property_id,source:'property',conditions:'',expectedUpdatedAt:'2026-12-04T00:00:00Z'});
  expect(clearRes.status).toBe(200);
  const cleared=await clearRes.json() as {offer:{offer_price_man:number;conditions:string|null;financing:string}};
  expect(cleared.offer.offer_price_man).toBe(700);
  expect(cleared.offer.financing).toBe('融資');
  expect(cleared.offer.conditions).toBeNull();

  // Export with area=other-kanto & nested raw.notion object
  const expRes=await exportGet({request:new Request('https://cloud-local-task-dashboard.pages.dev/api/property-export?scope=contacts&area=other-kanto&genre=%E6%88%B8%E5%BB%BA',{headers:{Authorization:'Bearer '+token}}),env} as never);
  expect(expRes.status).toBe(200);
  const xml=Object.values(unzipSync(new Uint8Array(await expRes.arrayBuffer()))).map(v=>strFromU8(v)).join('\n');
  expect(xml).toContain('埼玉ホーム');
  expect(xml).toContain('048-000-1111');

  // Protect sent offers from overwrite
  const dbSent=mockDb({
   properties:[baseProp],
   offers:[{
    offer_id:'offer:sent1',canonical_id:'ad:'+baseProp.source_url,source_id:baseProp.property_id,
    source:'property',label:baseProp.name,offer_price_man:700,status:'sent',updated_at:'2026-12-04T00:00:00Z',
   }],
  });
  const sentRes=await offersPost({
   request:new Request('https://cloud-local-task-dashboard.pages.dev/api/property-offers',{
    method:'POST',
    headers:{Authorization:'Bearer '+token,Origin:'https://cloud-local-task-dashboard.pages.dev','Content-Type':'application/json'},
    body:JSON.stringify({key:'ad:'+baseProp.source_url,id:baseProp.property_id,source:'property',offerPriceMan:680}),
   }),
   env:{TCC_ACCESS_TOKEN:token,HIRO_DATA:dbSent},
  } as never);
  expect(sentRes.status).toBe(409);

  // Withdrawing a sent offer preserves original price/financing/conditions
  const withdrawRes=await offersPost({
   request:new Request('https://cloud-local-task-dashboard.pages.dev/api/property-offers',{
    method:'POST',
    headers:{Authorization:'Bearer '+token,Origin:'https://cloud-local-task-dashboard.pages.dev','Content-Type':'application/json'},
    body:JSON.stringify({key:'ad:'+baseProp.source_url,id:baseProp.property_id,source:'property',status:'withdrawn',offerPriceMan:100,expectedUpdatedAt:'2026-12-04T00:00:00Z'}),
   }),
   env:{TCC_ACCESS_TOKEN:token,HIRO_DATA:dbSent},
  } as never);
  expect(withdrawRes.status).toBe(200);
  const withdrawn=await withdrawRes.json() as {offer:{status:string;offer_price_man:number}};
  expect(withdrawn.offer.status).toBe('withdrawn');
  expect(withdrawn.offer.offer_price_man).toBe(700);

  // Guard against offer XSS via innerHTML in client script
  const html=renderUnified({bank:'all',area:'all',page:1,mode:'inventory',q:'',source:'all',genre:'',structure:'',sort:'score',scored:'all'},{total:0,limit:25,rows:[]},[]);
  expect(html).not.toContain('oList.innerHTML=');
  expect(html).not.toContain('box.innerHTML=');
 });
});
