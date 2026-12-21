import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import AutomationConsolidation from './AutomationConsolidation';
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it('uses owner data only and clears previous evidence when access is lost',async()=>{
 const fetcher=vi.fn().mockResolvedValueOnce(Response.json({state:'checked',checkedAt:'2026-12-21T05:00:00Z',counts:{verified:1,kept:0,paused:1,pending:0},rows:[
  {id:'1',title:'架空の旧定期ジョブ',state:'paused',replacement:'架空の集約先',summary:'架空の確認済み',evidenceUrl:'https://chatgpt.com/c/test'},
 ]})).mockResolvedValueOnce(new Response('{}',{status:401}));
 vi.stubGlobal('fetch',fetcher);
 render(<AutomationConsolidation/>);
 expect(await screen.findByText(/停止確認済み 1件/)).toBeVisible();
 expect(screen.getByRole('link',{name:'根拠を開く',hidden:true})).toHaveAttribute('href','https://chatgpt.com/c/test');
 expect(fetcher).toHaveBeenCalledWith('/api/automation-consolidation',expect.objectContaining({cache:'no-store',credentials:'same-origin'}));
 fireEvent.click(screen.getByRole('button',{name:'集約状況を再取得'}));
 await waitFor(()=>expect(screen.queryByText('架空の旧定期ジョブ')).not.toBeInTheDocument());
});
it('does not substitute zero when the snapshot is missing',async()=>{
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({state:'unavailable',checkedAt:null,counts:null,rows:[]})));
 render(<AutomationConsolidation/>);
 expect(await screen.findByText(/未確認です。0件とは判定しません/)).toBeVisible();
 expect(screen.queryByText(/判定確認済み/)).not.toBeInTheDocument();
});
