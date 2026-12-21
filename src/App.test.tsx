import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import App from './App';
import { fallbackSnapshot } from './sample';

vi.mock('./TaskHub', () => ({ default: () => null }));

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
  expect(screen.getByRole('link',{name:'テーマ別の会話を開く →'})).toHaveAttribute('href','#discuss');
  initial.unmount();
  authorized = true;
  render(<App />);
  expect(await screen.findByText(event.message)).toBeInTheDocument();
});
test('renders the public BOT status panel on the default hub route', async () => {
  window.location.hash = '';
  const now = new Date().toISOString();
  const snapshot = { checkedAt: now, bots: [
    { id: 'dot', authStatus: 'unknown', authCheckedAt: null, lastSlackPostAt: now, evidence: 'Slack post verified.' },
    { id: 'ollama', authStatus: 'ok', authCheckedAt: now, lastSlackPostAt: now, evidence: 'Local API and Slack auth.test.' },
    { id: 'claude-duet', authStatus: 'ok', authCheckedAt: now, lastSlackPostAt: now, evidence: 'Slack auth.test.' },
    { id: 'grok', authStatus: 'ok', authCheckedAt: now, lastSlackPostAt: now, evidence: 'Slack auth.test.' },
    { id: 'muse', authStatus: 'ok', authCheckedAt: now, lastSlackPostAt: now, evidence: 'TCC heartbeat and Slack auth.test.' },
  ] };
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = String(input);
    if (url.startsWith('/api/state')) return Response.json({ agents: [{ name: 'muse', status: 'idle', lastSeenAt: now }], tasks: [], jobs: [], events: [], authenticated: false });
    if (url.startsWith('/api/ollama-health')) return Response.json({ status: 'running', updatedAt: now });
    if (url.startsWith('/data/bot-status.json')) return Response.json(snapshot);
    return Response.json(fallbackSnapshot);
  }));
  render(<App />);
  const panel = await screen.findByRole('region', { name: 'BOT\u7a3c\u50cd\u72b6\u614b' });
  for (const name of ['DOT', 'Ollama', 'Claude Duet', 'Grok', 'Muse']) expect(within(panel).getByText(name)).toBeInTheDocument();
  expect(within(panel).getByText('\u7a3c\u50cd\u4e2d')).toBeInTheDocument();
  expect(within(panel).getByText('\u5f85\u6a5f\u4e2d')).toBeInTheDocument();
});
