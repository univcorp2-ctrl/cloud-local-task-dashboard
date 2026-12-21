import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import '@testing-library/jest-dom/vitest';
import BotStatusPanel, { type BotStatusSnapshot } from './BotStatusPanel';
import type { AgentBeat } from './controlState';

afterEach(() => cleanup());

test('renders five bots and distinguishes live heartbeat from auth evidence', () => {
  const iso = new Date(Date.now() - 60_000).toISOString();
  const snapshot: BotStatusSnapshot = { checkedAt: iso, bots: [
    { id: 'dot', authStatus: 'unknown', authCheckedAt: null, lastSlackPostAt: iso, evidence: 'DOT Slack post verified; heartbeat not reported.' },
    { id: 'ollama', authStatus: 'ok', authCheckedAt: iso, lastSlackPostAt: iso, evidence: 'Local API and Slack auth.test.' },
    { id: 'claude-duet', authStatus: 'ok', authCheckedAt: iso, lastSlackPostAt: iso, evidence: 'Slack auth.test.' },
    { id: 'grok', authStatus: 'ok', authCheckedAt: iso, lastSlackPostAt: iso, evidence: 'Slack auth.test.' },
    { id: 'muse', authStatus: 'ok', authCheckedAt: iso, lastSlackPostAt: iso, evidence: 'TCC heartbeat and Slack auth.test.' },
  ] };
  const agents: AgentBeat[] = [{ name: 'muse', status: 'idle', lastSeenAt: iso }];
  render(<BotStatusPanel agents={agents} ollama={{ status: 'running', updatedAt: iso }} snapshot={snapshot} />);
  expect(screen.getByRole('region', { name: 'BOT\u7a3c\u50cd\u72b6\u614b' })).toBeInTheDocument();
  for (const name of ['DOT', 'Ollama', 'Claude Duet', 'Grok', 'Muse']) expect(screen.getByText(name)).toBeInTheDocument();
  expect(screen.getByText('\u7a3c\u50cd\u4e2d')).toBeInTheDocument();
  expect(screen.getByText('\u5f85\u6a5f\u4e2d')).toBeInTheDocument();
  expect(screen.getAllByText('\u672a\u5831\u544a')).toHaveLength(3);
  expect(screen.getAllByText('\u8a8d\u8a3cOK')).toHaveLength(4);
  expect(screen.getByText('\u672a\u691c\u8a3c')).toBeInTheDocument();
});
