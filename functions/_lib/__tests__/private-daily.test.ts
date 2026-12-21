import { describe, expect, it } from 'vitest';
import { onRequest } from '../../api/private-daily';
import { parseDaily, jstDay } from '../daily';
import { MemoryKV } from '../kv';

const owner = 'fixture-owner-access-for-private-test';
const agent = 'fixture-agent-access-for-private-test';
const md = `---\ndate: 2026-12-21\n---\n# 2026-12-21（月）\n\n## 攻め\n- [ ] 内見 10:00\n- [x] 電話\n\n## 守り\n- [ ] 決算\n\n## メモ\nfree text\n`;
const call = (kv: MemoryKV, method: string, token?: string, body?: unknown, q = '') => onRequest({
  request: new Request('https://d.example/api/private-daily' + q, { method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }),
  env: { TCC_ACCESS_TOKEN: owner, TCC_AGENT_TOKEN: agent, TCC_STATE: kv },
} as never) as Promise<Response>;

describe('daily checklist', () => {
  it('parses sections and boxes, skipping empty sections', () => {
    const l = parseDaily(md);
    expect(l.title).toBe('2026-12-21（月）');
    expect(l.sections.map((s) => s.heading)).toEqual(['攻め', '守り']);
    expect(l.sections[0].items.map((i) => i.checked)).toEqual([false, true]);
  });
  it('requires auth, lets the agent write, and keeps owner ticks', async () => {
    const kv = new MemoryKV();
    const day = jstDay();
    expect((await call(kv, 'GET')).status).toBe(401);
    expect((await call(kv, 'PUT', agent, { date: day, markdown: md })).status).toBe(200);
    expect((await call(kv, 'GET', agent)).status).toBe(403);
    const first = await (await call(kv, 'GET', owner)).json() as { sections: { items: { id: string; checked: boolean }[] }[]; stale: boolean };
    expect(first.stale).toBe(false);
    const id = first.sections[0].items[0].id;
    expect((await call(kv, 'PATCH', agent, { date: day, id, checked: true })).status).toBe(403);
    expect((await call(kv, 'PATCH', owner, { date: day, id, checked: true })).status).toBe(200);
    const again = await (await call(kv, 'GET', owner)).json() as typeof first;
    expect(again.sections[0].items[0].checked).toBe(true);
  });
  it('falls back to the latest earlier list and rejects bad input', async () => {
    const kv = new MemoryKV();
    const prev = new Date(Date.parse(jstDay() + 'T00:00:00Z') - 2 * 86_400_000).toISOString().slice(0, 10);
    await call(kv, 'PUT', owner, { date: prev, markdown: md });
    const j = await (await call(kv, 'GET', owner)).json() as { date: string; stale: boolean };
    expect(j).toMatchObject({ date: prev, stale: true });
    expect((await call(kv, 'PUT', owner, { date: prev, markdown: 'no boxes' })).status).toBe(400);
    expect((await call(kv, 'PATCH', owner, { date: '2020-01-01', id: 'abc', checked: true })).status).toBe(404);
  });
});
