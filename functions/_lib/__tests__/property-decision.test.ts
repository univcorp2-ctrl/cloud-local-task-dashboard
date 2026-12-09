import { describe,expect,it } from 'vitest';
import {evidenceGate,normalizePacket,renderDecisionPage} from '../property-decision';
const now=Date.parse('2026-12-09T13:50:00Z');
const raw={eventId:'ev:1',canonicalId:'ad:test',lane:'jfc',label:'確認用テスト',verifiedAt:'2026-12-09T13:50:00Z',inventoryAt:'2026-12-08T10:20:00Z',inventory:'available',broker:'仲介',replyUrl:'https://mail.google.com/mail/u/0/#all/0123456789abcdef',documentsUrl:'https://drive.google.com/file/d/test/view',analysisUrl:'https://drive.google.com/file/d/analysis/view',priceMan:500};
const first={canonical_id:'ad:test',offer_status:'accepted',grip_evidence:{stage:'first',sent:raw.replyUrl,received:raw.replyUrl,rank:raw.replyUrl},deadline_at:'',inventory_status:'available',closure:'',archived:false} as const;
describe('購入判断の根拠ゲート',()=>{
 it('担当者と主要資料とHTMLがあれば、買付なしでも準備枠へ',()=>{
  expect(evidenceGate(normalizePacket(raw,now),undefined,now)).toMatchObject({ready:true,decision:false});
 });
 it('仲介受領と一番手、売主承諾が揃わない限り購入判断に入れない',()=>{
  const p=normalizePacket(raw,now);
  expect(evidenceGate(p,{...first,offer_status:'sent'},now).decision).toBe(false);
  expect(evidenceGate(p,{...first,grip_evidence:{...first.grip_evidence,stage:'received'}},now).decision).toBe(false);
  expect(evidenceGate(p,first,now).decision).toBe(true);
 });
 it('期限切れ・終了・主要リスクがあれば購入判断を閉じる',()=>{
  const p=normalizePacket(raw,now);
  expect(evidenceGate(p,first,now+72*3600000).ready).toBe(false);
  expect(evidenceGate(p,{...first,inventory_status:'ended'},now).ready).toBe(false);
  expect(evidenceGate(p,{...first,deadline_at:'2026-12-09T12:00:00Z'},now).decision).toBe(false);
  expect(evidenceGate({...p,blocking:'法規資料不足'},first,now).decision).toBe(false);
 });
 it('メール証拠を広告や権限トークン付きURLで代用しない',()=>{
  expect(()=>normalizePacket({...raw,replyUrl:'https://suumo.jp/a'},now)).toThrow();
  expect(()=>normalizePacket({...raw,analysisUrl:'https://drive.google.com/file/d/x?token=abc'},now)).toThrow();
 });
 it('表示時にデータをエスケープし資料・HTML・メールを別々にリンクする',()=>{
  const p=normalizePacket({...raw,label:'<img src=x>'},now);
  const html=renderDecisionPage([p],null,{lane:'jfc',view:'ready'},now);
  expect(html).toContain('&lt;img src=x&gt;');
  expect(html).not.toContain('<img src=x>');
  expect(html).toContain('担当者の原文');
  expect(html).toContain('物件資料');
  expect(html).toContain('HTML分析');
  expect(html).toContain('60秒');
  expect(renderDecisionPage([p],[],{lane:'shizuoka',view:'all'},now)).not.toContain('&lt;img src=x&gt;');
 });
});
