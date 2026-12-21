import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DailyChecklist, { plain } from './DailyChecklist';

const list = { date: '2026-12-21', today: '2026-12-21', stale: false, title: '', sections: [{ heading: '攻め', items: [{ id: 'a1', text: '履歴書を送る（[[履歴書 12月版]]）', checked: false }] }] };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('DailyChecklist', () => {
  it('strips wikilinks', () => expect(plain('x [[a|b]] [[c]]')).toBe('x b c'));
  it('shows the list and saves a tick', async () => {
    const f = vi.fn(async (_u: string, init?: RequestInit) => new Response(JSON.stringify(init?.method === 'PATCH' ? { ok: true } : list), { status: 200 }));
    vi.stubGlobal('fetch', f);
    render(<DailyChecklist />);
    const box = await screen.findByRole('checkbox', { name: /履歴書 12月版/ });
    fireEvent.click(box);
    await waitFor(() => expect(f.mock.calls.some(([, i]) => i?.method === 'PATCH' && String(i.body).includes('"checked":true'))).toBe(true));
    expect(screen.getByText('1/1')).toBeTruthy();
  });
  it('reverts the tick when saving fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => init?.method === 'PATCH' ? new Response('{}', { status: 500 }) : new Response(JSON.stringify(list), { status: 200 })));
    render(<DailyChecklist />);
    const box = await screen.findByRole('checkbox');
    fireEvent.click(box);
    expect(await screen.findByRole('alert')).toBeTruthy();
    await waitFor(() => expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false));
  });
});
