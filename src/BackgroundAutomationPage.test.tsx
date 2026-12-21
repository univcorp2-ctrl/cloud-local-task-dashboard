import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import BackgroundAutomationPage from './BackgroundAutomationPage';
import { buildBackgroundSummary } from './backgroundTasks';
import type { ControlSnapshot } from './controlState';

const sampleState: ControlSnapshot = {
  ok: true,
  generatedAt: '2026-12-17T02:45:00Z',
  updatedAt: '2026-12-17T02:43:00Z',
  quotas: [],
  kpis: [],
  metrics: [],
  agents: [],
  events: [
    {
      at: '2026-12-18T01:09:00Z',
      actor: 'Antigravity',
      kind: 'success',
      message: '[Antigravity] AGY-gut-briefing｜成功｜再実行exit=0',
      topic: 'ai-board',
    },
  ],
  authenticated: true,
  scope: 'authenticated_control_state',
  jobCounts: { total: 5, running: 0, failed: 1 },
  jobs: [
    {
      source: 'claude-cloud',
      label: 'Claude定期タスク',
      observedAt: '2026-12-17T02:00:00Z',
      updatedAt: '2026-12-17T02:00:00Z',
      actor: 'claude-jobs-sync',
      items: [
        {
          id: 'trig_top10',
          name: '【見る①】物件ベスト10レポート',
          platform: 'claude',
          schedule: '47 7,12,17 * * *',
          scheduleLabel: '7/12/17時47分',
          enabled: true,
          oneShot: false,
          status: 'success',
          lastRunAt: '2026-12-16T08:47:00Z',
          lastFinishedAt: null,
          nextRunAt: '2026-12-17T03:47:00Z',
          durationSeconds: null,
          model: 'sonnet',
          runsPerWeek: 21,
          category: '不動産',
          note: null,
          link: null,
        },
        {
          id: 'trig_vision',
          name: '毎朝のビジョン確認',
          platform: 'claude',
          schedule: '53 6 * * 0-5',
          scheduleLabel: '毎日06:53（日月火水木金）',
          enabled: true,
          oneShot: false,
          status: 'success',
          lastRunAt: '2026-12-16T21:53:00Z',
          lastFinishedAt: null,
          nextRunAt: '2026-12-17T21:53:00Z',
          durationSeconds: null,
          model: 'sonnet',
          runsPerWeek: 6,
          category: 'レポート',
          note: null,
          link: null,
        },
        {
          id: 'trig_retired',
          name: '【攻め】代替投資・座組ハンター',
          platform: 'claude',
          schedule: '37 14 * * 0-5',
          scheduleLabel: '毎日14:37（日月火水木金）',
          enabled: true,
          oneShot: false,
          status: 'scheduled',
          lastRunAt: '2026-12-16T05:37:00Z',
          lastFinishedAt: null,
          nextRunAt: '2026-12-17T05:37:00Z',
          durationSeconds: null,
          model: 'sonnet',
          runsPerWeek: 6,
          category: null,
          note: null,
          link: null,
        },
      ],
    },
    {
      source: 'pc-bg-tasks',
      label: 'PC裏方タスク（AGY / Codex）',
      observedAt: '2026-12-17T02:43:00Z',
      updatedAt: '2026-12-17T02:43:00Z',
      actor: 'pc-bgtasks-push',
      items: [
        {
          id: 'AGY-bukken-top10',
          name: '物件ベスト10レポート',
          platform: 'antigravity',
          schedule: 'AGY-bukken-top10',
          scheduleLabel: '毎日 07:47 / 12:47 / 17:47',
          enabled: false,
          oneShot: false,
          status: 'paused',
          lastRunAt: null,
          lastFinishedAt: null,
          nextRunAt: null,
          durationSeconds: null,
          model: null,
          runsPerWeek: null,
          category: 'antigravity',
          note: 'win=AGY-bukken-top10｜state=Disabled｜res=267011｜Windows無効｜trig=trig_top10',
          link: null,
        },
        {
          id: 'AGY-nishinari-hunter',
          name: '西成さん向け物件探し',
          platform: 'antigravity',
          schedule: 'AGY-nishinari-hunter',
          scheduleLabel: '日〜金 10:07（土休）',
          enabled: true,
          oneShot: false,
          status: 'failed',
          lastRunAt: '2026-12-17T01:07:07Z',
          lastFinishedAt: null,
          nextRunAt: '2026-12-18T01:07:07Z',
          durationSeconds: null,
          model: null,
          runsPerWeek: null,
          category: 'antigravity',
          note: 'win=AGY-nishinari-hunter｜state=Ready｜res=3｜失敗(結果コード 3 / 0x3)',
          link: null,
        },
        {
          id: 'Codex-Queue-Runner',
          name: 'Codex-Queue-Runner',
          platform: 'codex',
          schedule: 'Codex-Queue-Runner',
          scheduleLabel: '1時間ごと',
          enabled: true,
          oneShot: false,
          status: 'success',
          lastRunAt: '2026-12-17T02:35:00Z',
          lastFinishedAt: null,
          nextRunAt: '2026-12-17T03:35:00Z',
          durationSeconds: null,
          model: null,
          runsPerWeek: null,
          category: 'codex',
          note: 'win=Codex-Queue-Runner｜state=Ready｜res=0｜成功(0)',
          link: null,
        },
      ],
    },
    {
      source: 'handoff-ledger',
      label: '引き継ぎ台帳（HANDOFF_LEDGER）',
      observedAt: '2026-12-17T02:43:00Z',
      updatedAt: '2026-12-17T02:43:00Z',
      actor: 'pc-bgtasks-push',
      items: [
        {
          id: 'ledger:AGY-bukken-top10',
          name: '物件ベスト10レポート',
          platform: 'antigravity',
          schedule: 'AGY-bukken-top10',
          scheduleLabel: '毎日 07:47 / 12:47 / 17:47',
          enabled: false,
          oneShot: false,
          status: 'ended',
          lastRunAt: null,
          lastFinishedAt: null,
          nextRunAt: null,
          durationSeconds: null,
          model: null,
          runsPerWeek: null,
          category: 'Antigravity',
          note: 'to=Antigravity｜win=AGY-bukken-top10｜cstate=稼働中｜check=未確認｜trig=trig_top10',
          link: null,
        },
        {
          id: 'ledger:AGY-nishinari-hunter',
          name: '西成さん向け物件探し',
          platform: 'antigravity',
          schedule: 'AGY-nishinari-hunter',
          scheduleLabel: '日〜金 10:07（土休）',
          enabled: false,
          oneShot: false,
          status: 'ended',
          lastRunAt: null,
          lastFinishedAt: null,
          nextRunAt: null,
          durationSeconds: null,
          model: null,
          runsPerWeek: null,
          category: 'Antigravity',
          note: 'to=Antigravity｜win=AGY-nishinari-hunter｜fu=AGY再実行OK（12/18 10:10）｜cstate=稼働中｜check=未確認',
          link: null,
        },
        {
          id: 'ledger:row-18',
          name: '代替投資・座組ハンター',
          platform: 'other',
          schedule: 'なし',
          scheduleLabel: null,
          enabled: false,
          oneShot: false,
          status: 'ended',
          lastRunAt: null,
          lastFinishedAt: null,
          nextRunAt: null,
          durationSeconds: null,
          model: null,
          runsPerWeek: null,
          category: '廃止',
          note: 'to=廃止（90日計画）｜win=なし｜cstate=停止済み｜check=—',
          link: null,
        },
      ],
    },
  ],
};

describe('BackgroundAutomationPage', () => {
  it('reconciles ledger, Claude, and PC tasks into owner cards and red alerts', () => {
    const summary = buildBackgroundSummary(sampleState);
    expect(summary.counts.failed).toBe(1);
    expect(summary.counts.handoff).toBe(2);
    expect(summary.attentionRows.map((r) => r.name)).toContain('西成さん向け物件探し');
    expect(summary.byOwner.claude).toEqual([]);
    expect(summary.byOwner.dots.find(r=>r.name==='毎朝のビジョン確認')).toMatchObject({previousOwner:'claude',status:'handoff',lastRunText:expect.stringContaining('旧実行：'),nextRunText:'Dotsの個別実行は台帳で確認'});
    expect(summary.byOwner.codex.map((r) => r.name)).toContain('Codex-Queue-Runner');
    expect(summary.byOwner.retired.map((r) => r.name)).toContain('代替投資・座組ハンター');
    const nishinari = summary.rows.find((r) => r.winTaskName === 'AGY-nishinari-hunter');
    expect(nishinari?.followupOwner).toBe('AGY再実行OK（12/18 10:10）');
  });

  it('renders red alert banner, AI-colored cards, and switches to table view', () => {
    render(<BackgroundAutomationPage data={sampleState} connected={true} onConnect={vi.fn()} />);
    expect(screen.getByText(/止まっている・失敗しているタスク 1件/)).toBeInTheDocument();
    expect(screen.getAllByText(/AGY再実行OK（12\/18 10:10）/).length).toBeGreaterThan(0);
    expect(screen.getByLabelText('AI同士の連絡ボード')).toBeInTheDocument();
    expect(screen.getByText(/\[Antigravity\] AGY-gut-briefing｜成功｜再実行exit=0/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Claude 担当タスク')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Dots 担当タスク')).toHaveTextContent('毎朝のビジョン確認');
    expect(screen.getByLabelText('Antigravity 担当タスク')).toBeInTheDocument();
    expect(screen.getByLabelText('Codex 担当タスク')).toBeInTheDocument();
    expect(screen.getByLabelText('Dots 担当タスク')).toBeInTheDocument();
    expect(screen.getByLabelText('廃止 担当タスク')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '一覧表' }));
    expect(screen.getByLabelText('全タスク一覧表')).toBeInTheDocument();
    expect(screen.getByText('フォロー担当')).toBeInTheDocument();
    expect(screen.getByText('Codex-Queue-Runner')).toBeInTheDocument();
  });

  it('prompts authentication when not connected', () => {
    const onConnect = vi.fn();
    render(<BackgroundAutomationPage data={sampleState} connected={false} onConnect={onConnect} />);
    fireEvent.click(screen.getByRole('button', { name: 'メール・パスワードでログイン' }));
    expect(onConnect).toHaveBeenCalledTimes(1);
  });
});

it('keeps task details collapsed until selected and shows Muse separately', () => {
  render(<BackgroundAutomationPage data={sampleState} connected={true} onConnect={vi.fn()} />);
  const el = screen.getByRole('region', { name: 'Antigravity 担当タスク' });
  const disclosure = Array.from(el.querySelectorAll('summary')).find(s => s.textContent?.includes('西成さん向け物件探し'))!;
  expect(disclosure.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(disclosure);
  expect(disclosure.closest('details')).toHaveAttribute('open');
  expect(screen.getByRole('region', { name: 'Muse 担当タスク' })).toHaveTextContent('実行データは未取得');
});


it('separates verified Dots schedules, old Claude history, and expired work', () => {
  const old = sampleState.jobs![0].items[0];
  const jobs = [
    {...old, id:'cover-j05', name:'【裏方】物件 深掘り調査（毎朝05:17・見なくてOK）', enabled:false, status:'paused' as const},
    {...old, id:'cover-j07', name:'【裏方】DB統合の週次点検（月曜・見なくてOK）', enabled:false, status:'paused' as const},
    {...old, id:'cover-j10', name:'物件資料のDrive自動保存（毎日10:41・15:41・20:41）', enabled:false, status:'paused' as const},
    {...old, id:'cover-j11', name:'幸手・土屋様の返信ウォッチ（床面積・建築確認）', enabled:false, status:'paused' as const},
    {...old, id:'cover-buy', name:'買付4件（みずほ台・行田・青梅・上溝）の返信ウォッチ', enabled:false, status:'paused' as const},
    {...old, id:'expired-ma', name:'【攻め】格安M&A候補ハンター（毎日9:17・12/15まで）', enabled:false, status:'paused' as const},
    {...old, id:'unknown-claude', name:'動作未確認の旧ジョブ', enabled:false, status:'failed' as const},
  ];
  const snapshot = {...sampleState,jobs:[{...sampleState.jobs![0],items:jobs}]};
  const summary = buildBackgroundSummary(snapshot);
  expect(summary.counts).toMatchObject({covered:5,running:0,failed:0,stopped:0});
  expect(summary.rows.find(r=>r.id.includes('cover-j05'))).toMatchObject({status:'covered',legacyStatus:'停止中（Claude無効）',coverage:{schedule:'毎日 08:10 JST'}});
  expect(summary.rows.find(r=>r.id.includes('unknown-claude'))).toMatchObject({status:'handoff',legacyStatus:'直近の実行で失敗'});
  expect(summary.rows.find(r=>r.id.includes('expired-ma'))?.status).toBe('expired');
  render(<BackgroundAutomationPage data={snapshot} connected onConnect={vi.fn()} />);
  fireEvent.click(screen.getByRole('button',{name:'Dotsで定期確認 (5)'}));
  const buy=screen.getByText(jobs[4].name);
  expect(buy.closest('details')).toHaveTextContent('Dotsで返信監視');
  fireEvent.click(buy);
  expect(buy.closest('details')).toHaveTextContent('上溝は交渉終了で監視対象外');
  expect(screen.queryByText(jobs[5].name)).not.toBeInTheDocument();
});

it('shows the exact freee cutover without promoting older Muse data to a live status', () => {
  const old = sampleState.jobs![0].items[0];
  const name = 'freee×ChatGPT 納税額削減の継続指示（1時間ごと）';
  const snapshot = {...sampleState, jobs:[{...sampleState.jobs![0], source:'muse', observedAt:'2026-12-20T01:55:00Z', items:[
    {...old, id:'freee-tax-reduction-hourly', name, enabled:true, status:'running' as const},
    {...old, id:'tokyo-access-hunt-30min', name:'東京アクセス常時ハント', enabled:true, status:'running' as const},
    {...old, id:'kodate-700-hunt-30min', name:'戸建て700万円以下ハント', enabled:true, status:'running' as const},
  ]}]};
  const {byOwner} = buildBackgroundSummary(snapshot);
  expect(byOwner.dots.find(r=>r.name==='Airly/freeeの決算監査')).toMatchObject({status:'covered',previousOwner:'muse',lastRunOk:'ok'});
  expect(byOwner.retired.find(r=>r.name===name)).toMatchObject({status:'stopped',nextRunText:'—',statusDetail:expect.stringContaining('Muse報告')});
  expect(byOwner.muse.map(r=>r.name)).toEqual(expect.arrayContaining(['東京アクセス常時ハント','戸建て700万円以下ハント']));
  render(<BackgroundAutomationPage data={snapshot} connected onConnect={vi.fn()} />);
  const card=screen.getByText('Airly/freeeの決算監査');
  fireEvent.click(card);
  expect(card.closest('details')).toHaveTextContent('毎正時：4工程／30分ごと：読み取り');
  expect(card.closest('details')).toHaveTextContent('帳簿修正・申告・納付は対象外');
});

it.each([true, false])('keeps later Muse receipts distinct from the cutover report (enabled=%s)', (enabled) => {
  const old = sampleState.jobs![0].items[0];
  const snapshot = {...sampleState, jobs:[{...sampleState.jobs![0], source:'muse', observedAt:'2026-12-20T04:08:00Z', items:[
    {...old, id:'freee-tax-reduction-hourly', name:'旧freee', enabled, status:enabled ? 'running' as const : 'paused' as const},
  ]}]};
  const {byOwner} = buildBackgroundSummary(snapshot);
  expect(byOwner.dots.find(r=>r.name==='Airly/freeeの決算監査')).toMatchObject({status:'covered',needsAttention:enabled});
  if (enabled) {
    expect(byOwner.muse.find(r=>r.name==='旧freee')).toMatchObject({status:'running',needsAttention:true});
  } else {
    expect(byOwner.retired.find(r=>r.name==='旧freee')).toMatchObject({status:'stopped',statusDetail:'停止を最新の取得で確認'});
  }
});
