import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import CrmPage from './CrmPage';
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it('protects records behind owner auth and links into the existing login flow',async()=>{
 const req=vi.fn().mockResolvedValue(new Response('{}',{status:401}));vi.stubGlobal('fetch',req);
 render(<CrmPage/>);
 expect(await screen.findByRole('link',{name:'メール・パスワードでログイン'})).toHaveAttribute('href','/api/owner-login?view=crm');
 expect(screen.queryByRole('button',{name:'買付・打診の返信'})).not.toBeInTheDocument();
 expect(req).toHaveBeenCalledWith('/api/crm',expect.objectContaining({credentials:'same-origin',cache:'no-store'}));
});
it('renders all three views, makes partial data explicit and removes records after logout',async()=>{
 const at='2026-01-02T12:00:00Z';
 const fetcher=vi.fn().mockResolvedValueOnce(Response.json({state:'ready',checkedAt:at,
   coverage:[{view:'buy_replies',state:'verified',detail:'架空の受信範囲'},{view:'matches_unsent',state:'partial',detail:'架空の送信照合範囲'},{view:'followups_due',state:'unavailable',detail:'架空の未取得'}],
   rows:[{id:'fixture-1',view:'buy_replies',title:'架空の確定返信',status:'返信受領',summary:'架空の返信要約',party:'架空の相手',evidenceUrl:'https://chatgpt.com/c/fixture',observedAt:at}]}))
  .mockResolvedValueOnce(new Response('{}',{status:401}));
 vi.stubGlobal('fetch',fetcher);render(<CrmPage/>);
 expect(await screen.findByText('架空の確定返信')).toBeVisible();
 expect(screen.getByRole('link',{name:'原本で確認する'})).toHaveAttribute('href','https://chatgpt.com/c/fixture');
 fireEvent.click(screen.getByRole('button',{name:'条件マッチ（未送信）'}));
 expect(screen.getByText(/全体の件数ではありません/)).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'フォロー期限到来'}));
 expect(screen.getByText(/件数は未判定/)).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'買付・打診の返信'}));
 expect(screen.getByText('架空の確定返信')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'確認結果を再取得'}));
 await waitFor(()=>expect(screen.queryByText('架空の確定返信')).not.toBeInTheDocument());
});
it('does not fabricate an empty snapshot',async()=>{
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({state:'unavailable',checkedAt:null,coverage:[],rows:[]})));
 render(<CrmPage/>);
 expect(await screen.findByText(/0件とは判定しません/)).toBeVisible();
 expect(screen.queryByRole('button',{name:'買付・打診の返信'})).not.toBeInTheDocument();
});
it('paginates all loaded rows and explicitly separates known historical total',async()=>{
 const at='2026-01-02T12:00:00Z';
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({state:'ready',checkedAt:at,
   coverage:[{view:'buy_replies',state:'partial',detail:'架空の一部取得',total:90}],
   rows:Array.from({length:26},(_,i)=>({id:'fixture-'+i,view:'buy_replies',title:'架空返信 '+(i+1),status:'返信受領',summary:'架空の要約',evidenceUrl:'https://chatgpt.com/c/fixture',observedAt:at}))})));
 render(<CrmPage/>);
 expect(await screen.findByText(/読み込み済み：26件.*対象総数：90件/)).toBeVisible();
 expect(screen.getByText(/表示 1–25件目/)).toBeVisible();
 expect(screen.queryByText('架空返信 26')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'次のページ'}));
 expect(screen.getByText('架空返信 26')).toBeVisible();
 expect(screen.getByRole('button',{name:'次のページ'})).toBeDisabled();
});

it('separates confirmed contacts from unclassified candidates and filters confirmed rows',async()=>{
 const at='2026-01-02T12:00:00Z';
 const row={id:'contact-1',title:'架空の連絡先',status:'返信受領',summary:'架空の要約',evidenceUrl:'https://mail.google.com/mail/u/0/#all/fixture',observedAt:at};
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({state:'ready',checkedAt:at,coverage:[],rows:[],
   contacts:{coverage:{state:'partial',detail:'照合範囲',candidateCount:154},rows:[row,{...row,id:'contact-2',title:'架空の停止先',status:'停止済み'}]}})));
 render(<CrmPage/>);
 fireEvent.click(await screen.findByRole('button',{name:'顧客一覧'}));
 expect(screen.getByRole('button',{name:'確認済み 2件'})).toHaveAttribute('aria-pressed','true');
 fireEvent.change(screen.getByRole('combobox',{name:'状態で絞り込む'}),{target:{value:'停止済み'}});
 expect(screen.getByText('架空の停止先')).toBeVisible();
 expect(screen.queryByText('架空の連絡先')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'要分類 154件'}));
 expect(screen.getByText(/顧客数に加えていません/)).toBeVisible();
 expect(screen.queryByText('架空の停止先')).not.toBeInTheDocument();
});
