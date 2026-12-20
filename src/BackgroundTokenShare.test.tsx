import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import BackgroundTokenShare, { parseBackgroundTokenShare } from './BackgroundTokenShare';

const old = '2026-01-01T00:00:00Z';
const fixture = (generatedAt = new Date().toISOString()) => ({
  generatedAt, period: '30d', total30d: 100,
  tasks: [
    { id: 'a', executor: 'Codex CLI', tokens: { '30d': 55 } },
    { id: 'b', executor: 'Codex / Python', tokens: { '30d': 10 } },
    { id: 'c', executor: 'Antigravity CLI', tokens: { '30d': null } },
    { id: 'd', executor: 'Muse', tokens: { '30d': 0 } },
  ],
});

afterEach(() => vi.unstubAllGlobals());
describe('background token share', () => {
  it('uses one window and denominator, preserving unknown attribution and measured zero', () => {
    expect(parseBackgroundTokenShare(fixture())?.amounts).toEqual({ codex: 55, muse: 0, unattributed: 45 });
  });
  it('rejects inconsistent, mismatched-window and duplicate counts', () => {
    expect(parseBackgroundTokenShare({ ...fixture(), total30d: 50 })).toBeNull();
    expect(parseBackgroundTokenShare({ ...fixture(), period: '7d' })).toBeNull();
    const data = fixture();
    expect(parseBackgroundTokenShare({ ...data, tasks: [...data.tasks, data.tasks[0]] })).toBeNull();
  });
  it('labels observed share and unmeasured groups without treating them as zero', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(fixture()))));
    render(<BackgroundTokenShare />);
    expect(await screen.findByText('55%', { selector: '.bg-token-data > ul strong' })).toBeInTheDocument();
    expect(within(screen.getByText('Muse').closest('li')!).getByText('0%')).toBeInTheDocument();
    expect(within(screen.getByText('Antigravity').closest('li')!).getByText('未計測')).toBeInTheDocument();
  });
  it('puts stale observations behind a labeled disclosure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(fixture(old)))));
    render(<BackgroundTokenShare />);
    const heading = await screen.findByText(/過去の参考値を開く/);
    expect(heading.closest('details')).not.toHaveAttribute('open');
    fireEvent.click(heading);
    expect(heading.closest('details')).toHaveAttribute('open');
  });
});
