import {describe,it,expect,vi,afterEach} from 'vitest';
import {render,screen,fireEvent,cleanup} from '@testing-library/react';
import OperationsPulse from './OperationsPulse';
import {makePulse,classify} from './operationPulse';
import type {ControlSnapshot,JobItem,JobsRecord} from './controlState';
const now=Date.parse('2026-12-25T07:00:00Z');
const job:JobItem={id:'fixture',name:'架空の実行',platform:'windows',schedule:'schedule',scheduleLabel:null,enabled:true,oneShot:false,status:'scheduled',lastRunAt:null,lastFinishedAt:null,nextRunAt:null,durationSeconds:null,model:null,runsPerWeek:null,category:null,note:null,link:null};
const rec:JobsRecord={source:'test-execution',label:'架空取得元',observedAt:'2026-12-25T06:50:00Z',updatedAt:'2026-12-25T06:50:00Z',actor:'test',items:[job]};
const snap={authenticated:true,agents:[],events:[],jobs:[rec]} as unknown as ControlSnapshot;
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
describe('operation pulse evidence',()=>{
 it('does not equate enabled, stale, or disabled with real running or owner stop',()=>{
  expect(classify(job,rec,now).state).toBe('waiting');
  expect(classify({...job,status:'running'},rec,now).state).toBe('running');
  expect(classify({...job,status:'running'},{...rec,observedAt:'2026-12-24T06:50:00Z'},now).state).toBe('unknown');
  expect(classify({...job,enabled:false,status:'paused'},rec,now).state).toBe('unknown');
  expect(classify({...job,enabled:false,status:'paused',note:'ownerStop=true｜ownerStopAt=2026-12-25T06:40:00Z'},rec,now).state).toBe('ownerStop');
  expect(classify({...job,status:'failed',note:'repairState=running｜repairObservedAt=2026-12-25T06:45:00Z'},rec,now).state).toBe('repair');
  expect(classify({...job,status:'success',lastRunAt:null},rec,now).state).toBe('unknown');
 });
 it('excludes handoff ledger from execution counts and never processes anonymous private rows',()=>{
  expect(makePulse({...snap,authenticated:false},now)).toBeNull();
  expect(makePulse({...snap,jobs:[rec,{...rec,source:'handoff-ledger'}]},now)?.rows).toHaveLength(1);
 });
 it('anonymous UI hides private job name even if malformed response includes rows',()=>{
  render(<OperationsPulse data={{...snap,authenticated:false}} onRefresh={vi.fn()}/>);
  expect(screen.queryByText(job.name)).not.toBeInTheDocument();
  expect(screen.getByText(/本人ログイン後/)).toBeInTheDocument();
 });
 it('shows filters and expanded source details with non-green priority',()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('{}',{status:401})));
  const source={...rec,observedAt:new Date().toISOString(),items:[{...job,status:'failed' as const}]};
  render(<OperationsPulse data={{...snap,jobs:[source]}} onRefresh={vi.fn()}/>);
  expect(screen.getByText(job.name)).toBeInTheDocument();
  fireEvent.click(screen.getByText(job.name));
  expect(screen.getByText(/エラー原証/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'すべて'}));
  expect(screen.getByRole('button',{name:'すべて'})).toHaveAttribute('aria-pressed','true');
 });
});
