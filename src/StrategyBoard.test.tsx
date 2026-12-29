import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import TaskHub,{type HubTask} from './TaskHub';
import {bankRelated,ganttSpan,taskDate} from './StrategyBoard';

const fixture:HubTask={id:'fixture',url:'https://notion.so/fixture',title:'例の作業',category:'分類',priority:'高',status:'進行中',owner:'人間',executor:'Hiro',assignedAi:'Hiro',due:'2027-02-01',nextAction:'資料照合',humanAction:'',executionStatus:'実行中',completed:false,goal:'目標A',planStart:'2027-01-03',planEnd:'2027-01-05',estimatedHours:2.5,executionWbs:'下準備・確認'};
const active=[fixture,{...fixture,id:'bank',title:'銀行の資料を整える'}];
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
describe('annual strategy board',()=>{
 it('uses the real planning end date before external due date',()=>{expect(taskDate(fixture)).toBe('2027-01-05');expect(ganttSpan(fixture)?.width).toBeGreaterThan(0);});
 it('rejects invalid or reversed planning intervals and does not invent bars',()=>{expect(ganttSpan({...fixture,planEnd:'2026-12-01'})).toBeNull();expect(ganttSpan({...fixture,planStart:null})).toBeNull();expect(taskDate({...fixture,planEnd:'bad date'})).toBe('2027-01-03');});
 it('filters bank work by canonical task fields',()=>{expect(bankRelated(active[1])).toBe(true);expect(bankRelated(fixture)).toBe(false);});
 it('hidden annual work and links when owner endpoint is unauthorized',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>new Response('{}',{status:401})));
  render(<TaskHub onConnect={()=>{}}/>);
  expect(await screen.findByText('本人ログインが必要です')).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'来年の目標'})).not.toBeInTheDocument();
 });
 it('switches between canonical annual view, finance link, and bank tasks without external writes',async()=>{
  const requests:Array<[string,string|undefined]>=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
   requests.push([url,init?.method]);
   if(url.includes('year=2027'))return Response.json({tasks:[fixture,{...fixture,id:'done',title:'終わった作業',completed:true}],truncated:false,lastSuccessfulSync:'2026-12-29T00:00:00Z'});
   if(url.includes('private-deals'))return Response.json({deals:[]});
   return Response.json({tasks:active,recentDone:[]});
  }));
  render(<TaskHub onConnect={()=>{}}/>);
  const nav=await screen.findByRole('navigation',{name:'統合メニュー'});
  expect(within(nav).getByRole('link',{name:/管理会計/})).toHaveAttribute('href','https://investment-plan-2027-2031.pages.dev/kanri/');
  fireEvent.click(within(nav).getByRole('button',{name:'来年の目標'}));
  expect(await screen.findByText('年間の作業進捗')).toBeInTheDocument();
  expect(screen.getAllByText('1/2 作業・50%').length).toBeGreaterThan(0);
  expect(screen.getAllByText('開始 2027-01-03').length).toBe(2);
  expect(screen.getAllByText('終了 2027-01-05').length).toBe(2);
  expect(screen.getAllByText('見積 2.5h').length).toBe(2);
  expect(screen.getByRole('region',{name:'目標・案件の切替'})).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'表'}));
  expect(screen.queryByLabelText('計画期間')).not.toBeInTheDocument();
  fireEvent.click(within(nav).getByRole('button',{name:'銀行開拓'}));
  expect(await screen.findByRole('heading',{name:'銀行開拓・資金調達'})).toBeInTheDocument();
  expect(screen.getByLabelText('銀行の資料を整えるを完了')).toBeInTheDocument();
  expect(screen.queryByLabelText('例の作業を完了')).not.toBeInTheDocument();
  expect(requests.every(([,method])=>method===undefined||method==='GET')).toBe(true);
 });
 it('does not display a rate on partial annual read',async()=>{
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
   if(url.includes('year=2027'))return Response.json({tasks:[fixture],truncated:true});
   if(url.includes('private-deals'))return Response.json({deals:[]});
   return Response.json({tasks:active,recentDone:[]});
  }));
  render(<TaskHub onConnect={()=>{}}/>);
  fireEvent.click(await screen.findByRole('button',{name:'来年の目標'}));
  expect(await screen.findByText('一部取得のみ。率は未確定。')).toBeInTheDocument();
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
 });
});
