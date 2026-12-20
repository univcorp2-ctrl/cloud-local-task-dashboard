import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import App from './App';
import { fallbackSnapshot } from './sample';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => fallbackSnapshot }));
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test('主要なダッシュボード情報を表示する', async () => {
  window.location.hash = '#automation';
  render(<App />);
  expect(screen.getByRole('heading', { name: 'クラウド & ローカル定期タスク' })).toBeInTheDocument();
  const backupEntries = await screen.findAllByText('Google Driveバックアップ');
  expect(backupEntries.length).toBeGreaterThanOrEqual(2);
  expect(screen.getByText('接続エージェント')).toBeInTheDocument();
});

test('only renders communication entries with the authenticated control snapshot', async () => {
  window.location.hash = '#automation';
  const event = { topic:'ai-board', actor:'Dots', at:'2026-12-20T01:00:00Z', kind:'info', message:'架空の連絡ログ' };
  let authorized = false;
  const fetcher = vi.fn(async (url: string) => {
    if (url.startsWith('/api/state')) return Response.json({ quotas:[], jobs:[], events:[event], authenticated:authorized });
    return Response.json(fallbackSnapshot);
  });
  vi.stubGlobal('fetch',fetcher);
  const initial = render(<App />);
  expect(await screen.findByText('連絡ログと議論の本文は本人接続後に表示します。')).toBeInTheDocument();
  expect(screen.queryByText(event.message)).not.toBeInTheDocument();
  expect(screen.getByRole('link',{name:'依頼・返答・結論を見る →'})).toHaveAttribute('href','#discuss');
  initial.unmount();
  authorized = true;
  render(<App />);
  expect(await screen.findByText(event.message)).toBeInTheDocument();
});
