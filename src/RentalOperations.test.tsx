import {render,screen,fireEvent,cleanup} from '@testing-library/react';
import {afterEach,expect,test,vi} from 'vitest';
import RentalOperations from './RentalOperations';

afterEach(()=>{cleanup();vi.unstubAllGlobals()});
test('shows next time, owner and action with private evidence',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>({items:[{
    id:'demo',title:'テスト案件',url:'https://example.com/task',status:'返信待ち',owner:'担当AI',
    next:'返信を照合',nextAt:'2026-12-11T17:20:00+09:00',reason:'受付のみ',
    latest:'受付済',updatedAt:'2026-12-11T08:00:00Z',evidenceUrl:'https://example.com/evidence',relatedUrl:'javascript:alert(1)',
  }]})}));
  render(<RentalOperations/>);
  const h=await screen.findByText('テスト案件');
  expect(screen.getByText(/17:20.*担当AI.*返信を照合/)).toBeInTheDocument();
  fireEvent.click(h);
  expect(screen.getByRole('link',{name:'問い合わせ台帳'})).toHaveAttribute('href','https://example.com/evidence');
  expect(screen.queryByRole('link',{name:'関連資料'})).toBeNull();
  expect(screen.getByText(/トークン数：未計測・全体比：未計測/)).toBeInTheDocument();
});
test('distinguishes denied access from absence of records',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:false,status:401}));
  render(<RentalOperations/>);
  expect(await screen.findByText(/取得できません。案件なしとは限りません/)).toBeInTheDocument();
});
