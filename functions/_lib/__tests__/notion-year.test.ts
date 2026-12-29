import {afterEach,describe,expect,it,vi} from 'vitest';
import {listTasks,toTask} from '../notion';

afterEach(()=>vi.unstubAllGlobals());
const page={id:'fixture',url:'https://notion.so/fixture',properties:{
 'タスク名':{title:[{plain_text:'例'}]},'計画開始日':{date:{start:'2027-01-10'}},
 '計画終了日':{date:{start:'2027-01-20'}},'見積工数h':{number:6.5},'実行WBS2027':{rich_text:[{plain_text:'確認→完了'}]},
 '完了':{checkbox:true},'アーカイブ':{checkbox:false}
}};
describe('year planning view',()=>{
 it('maps actual Notion columns without substituting deadline or zero',()=>{
  expect(toTask(page)).toMatchObject({planStart:'2027-01-10',planEnd:'2027-01-20',estimatedHours:6.5,executionWbs:'確認→完了'});
  expect(toTask({id:'none',url:'https://notion.so/none',properties:{}})).toMatchObject({planStart:null,planEnd:null,estimatedHours:null});
 });
 it('queries year bounds and excludes archived rows and retains completed rows',async()=>{
  let body:any;
  vi.stubGlobal('fetch',vi.fn(async(_url,init)=>{body=JSON.parse(String(init?.body));return Response.json({results:[page,{...page,id:'archive',properties:{...page.properties,'アーカイブ':{checkbox:true}}}],has_more:false})}));
  const result=await listTasks({NOTION_API_TOKEN:'fixture-only',NOTION_DATA_SOURCE_ID:'0f570283-d51e-4797-912a-57b54d72e381'},true,2027);
  expect(result.tasks).toHaveLength(1);
  expect(result.tasks[0].completed).toBe(true);
  expect(body.filter.or).toHaveLength(4);
  expect(body.filter.or[0].and).toEqual([{property:'アーカイブ',checkbox:{equals:false}},{property:'計画開始日',date:{on_or_after:'2027-01-01'}},{property:'計画開始日',date:{before:'2028-01-01'}}]);
 });
});
