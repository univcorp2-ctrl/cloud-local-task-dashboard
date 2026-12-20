import {cleanup, render, screen} from '@testing-library/react';
import {afterEach, expect, test} from 'vitest';
import OllamaHealth from './OllamaHealth';
afterEach(cleanup);

test('public card renders only actual run state and the JST update time', () => {
  const data = {status:'ok', updatedAt:'2026-12-20T06:49:12.000Z', model:'do not expose', error:'do not expose'};
  render(<OllamaHealth data={data} />);
  expect(screen.getByRole('status')).toHaveTextContent('正常');
  expect(screen.getByText(/15:49:12 JST/)).toBeVisible();
  expect(screen.queryByText(/do not expose/)).toBeNull();
});

test.each([['running','処理中'],['error','エラー'],['stale','更新遅延'],['constructor','未確認']])('status %s', (status,label) => {
  render(<OllamaHealth data={{status, updatedAt:null}} />);
  expect(screen.getByRole('status')).toHaveTextContent(label);
  expect(screen.getByText('最終更新: 未取得')).toBeVisible();
});
