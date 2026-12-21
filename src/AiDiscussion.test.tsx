import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import AiDiscussion from './AiDiscussion';
import AiWorkProgress from './AiWorkProgress';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); history.replaceState(null,'','#discuss'); });
const id='5d2f3c3d-08be-4dc6-b040-00277b110011';
const agents=['muse','antigravity','claude-duet','ollama','grok','gemini','dot'].map(id=>({id,configured:false,lastSeen:null,lastReply:null}));
it('requires owner sign-in rather than fake results', async () => {
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('{}',{status:401})));
  const connect=vi.fn();
  render(<AiDiscussion onConnect={connect} />);
  fireEvent.click(await screen.findByRole('button',{name:'オーナー接続'}));
  expect(connect).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button',{name:'議論を開始'})).not.toBeInTheDocument();
  expect(vi.mocked(fetch).mock.calls.some(([url])=>url==='/api/ai-work-progress')).toBe(false);
});
it('starts the selected task only with explicit sharing and displays the actual returned turn', async () => {
  let discussions: unknown[]=[];
  const fetcher=vi.fn(async (where:string,opts?:RequestInit)=>{
    if(where==='/api/private-tasks') return Response.json({tasks:[{id,title:'対象タスク'}]});
    if(opts?.method==='POST') {
      const parsed=JSON.parse(String(opts.body));
      expect(parsed.taskId).toBe(id);
      expect(parsed.reviewed).toBe(true);
      expect(parsed.participants).toContain('ollama');
      discussions=[{id:parsed.id,task_id:id,title:'対象タスク',brief:parsed.brief,created_at:'2026-12-17T01:00:00Z',expires_at:'2099-12-18T01:00:00Z',stopped_at:null,turns:[{position:0,agent:'dot',role:'結論',reply:'検証条件を比較する',replied_at:'2026-12-17T01:01:00Z',evidence_id:'test-evidence'}]}];
      return Response.json({id:parsed.id});
    }
    return Response.json({agents,discussions});
  });
  vi.stubGlobal('fetch',fetcher);
  render(<AiDiscussion onConnect={()=>{}} />);
  fireEvent.click(await screen.findByText('新しいスレッドを作る'));
  await screen.findByRole('option',{name:'対象タスク'});
  fireEvent.change(screen.getByLabelText('対象のタスク'),{target:{value:id}});
  fireEvent.change(screen.getByLabelText('各AIに共有する論点'),{target:{value:'前提は架空です'}});
  const ollama=screen.getByRole('checkbox',{name:/Ollama/});
  expect(ollama).not.toBeChecked();
  expect(screen.getByRole('checkbox',{name:/Grok/})).not.toBeChecked();
  expect(screen.getByRole('checkbox',{name:/Gemini/})).not.toBeChecked();
  fireEvent.click(ollama);
  const start=screen.getByRole('button',{name:'議論を開始'});
  expect(start).toBeDisabled();
  fireEvent.click(screen.getByText('AIの接続状況と設定'));
  expect(within(screen.getByRole('list',{name:'各AIの実接続状況'})).getAllByText(/未接続/)).toHaveLength(7);
  fireEvent.click(screen.getByLabelText(/タスク名・論点・議論中の発言を/));
  fireEvent.click(start);
  expect((await screen.findAllByText('検証条件を比較する')).some(node => node.closest('.ai-debate-outcome'))).toBe(true);
  await waitFor(()=>expect(screen.getByText(/1\/1発言/)).toBeVisible());
});

it('displays owner-only work progress with source, deadline, and backup; redacts it on unauthorized refresh', async () => {
  let loseAccess=false;
  const fetcher=vi.fn(async (where:string,opts?:RequestInit)=>{
    if(where==='/api/private-tasks') return Response.json({tasks:[]});
    if(where==='/api/ai-work-progress'){
      expect(opts?.cache).toBe('no-store');
      if(loseAccess)return Response.json({},{status:401});
      return Response.json({state:'checked',checkedAt:'2026-11-30T00:00:00Z',rows:[{
        title:'架空の照合タスク',status:'照合中',assignee:'テスト担当',next:'次回照合',due:'2026-12-19 18:00 JST',
        backup:'代替経路を確認',sourceLabel:'テスト正本',sourceUrl:'https://app.notion.com/p/sample',
      }]});
    }
    return Response.json({agents,discussions:[]});
  });
  vi.stubGlobal('fetch',fetcher);
  render(<AiWorkProgress ownerToken={null} />);
  const list=await screen.findByLabelText('AI作業進捗一覧');
  fireEvent.click(within(list).getByText('架空の照合タスク'));
  expect(within(list).getByText('代替経路を確認')).toBeVisible();
  expect(within(list).getByText('2026-12-19 18:00 JST')).toBeVisible();
  expect(within(list).getByRole('link',{name:'テスト正本'})).toHaveAttribute('href','https://app.notion.com/p/sample');
  loseAccess=true;
  fireEvent.click(screen.getByRole('button',{name:'進捗を再取得'}));
  await screen.findByText('進捗表を表示するにはオーナー接続が必要です。');
  expect(screen.queryByLabelText('AI作業進捗一覧')).not.toBeInTheDocument();
});

it('shows the recorded conclusion first and the shared inputs and peer replies on disclosure', async () => {
  const at = '2026-12-17T01:01:00Z';
  const turns = [
    { position: 0, agent: 'muse', role: '論点を整理', reply: '資料Aを照合', replied_at: at },
    { position: 1, agent: 'dot', role: '取りまとめ：各発言の合意・反対意見を分け、いつ誰が何をするかを提案する', reply: '判断は保留', replied_at: at },
  ];
  const d = { id, title: '架空案件の評価', task_id: id, brief: '前提資料を評価してください', created_at: at, expires_at: '2099-12-18T01:00:00Z', stopped_at: null, turns };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url === '/api/private-tasks' ? { tasks: [] } : { agents, discussions: [d] })));
  render(<AiDiscussion onConnect={() => {}} />);
  expect(screen.queryByLabelText('選択中のスレッド')).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('link',{name:/架空案件の評価/}));
  expect(await screen.findByText('判断は保留', { selector: '.ai-debate-outcome p' })).toBeVisible();
  const entries=screen.getByRole('list',{name:'AIの返答'});
  expect(within(entries).getAllByRole('listitem').filter(n=>n.parentElement===entries).map(n=>n.textContent?.includes('資料Aを照合'))).toEqual([true,true]);
  const prompts = screen.getAllByText('このAIに渡した依頼文');
  expect(prompts[1].closest('details')).not.toHaveAttribute('open');
  fireEvent.click(prompts[1]);
  expect(within(prompts[1].closest('details')!).getByText('資料Aを照合')).toBeVisible();
});

it('does not show a draft or incomplete reply as a conclusion', async () => {
  const at = '2026-12-17T01:01:00Z';
  const d = { id, title: '未完了案件', task_id: id, brief: '架空の論点', created_at: at, expires_at: '2099-12-18T01:00:00Z', stopped_at: null, turns: [
    { position: 0, agent: 'muse', role: '提案', reply: '架空の提案', replied_at: at },
    { position: 1, agent: 'dot', role: '結論', reply: null, replied_at: null },
  ] };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url === '/api/private-tasks' ? { tasks: [] } : { agents, discussions: [d] })));
  render(<AiDiscussion onConnect={() => {}} />);
  fireEvent.click(await screen.findByRole('link',{name:/未完了案件/}));
  expect(await screen.findByText(/まだ確定していません.*1\/2/)).toBeVisible();
  expect(document.querySelector('.ai-debate-outcome')).not.toHaveTextContent('架空の提案');
});

it('separates topics and shows only the chosen chronological thread, including direct links', async () => {
  const day = '2026-12-18T01:00:00Z';
  const make=(id:string,task_id:string,title:string,brief:string,reply:string)=>({id,task_id,title,brief,created_at:day,expires_at:'2099-01-01T00:00:00Z',stopped_at:null,
      turns:[{position:0,agent:'muse',role:'提案',reply,replied_at:day}]});
  const items=[make('thread1','task-a','契約','最初の依頼 A','最初の返答 A'),make('thread2','task-a','契約','別の依頼 A','別の返答 A'),make('thread3','task-b','融資','依頼 B','返答 B')];
  history.replaceState(null,'','#discuss?task=task-a&thread=thread2');
  vi.stubGlobal('fetch',vi.fn(async (url:string)=>Response.json(url==='/api/private-tasks'?{tasks:[]}:{agents,discussions:items})));
  render(<AiDiscussion onConnect={()=>{}}/>);
  expect(await screen.findByText('別の返答 A')).toBeVisible();
  expect(screen.queryByText('返答 B')).not.toBeInTheDocument();
  expect(screen.queryByText('最初の返答 A')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('スレッドを選ぶ'),{target:{value:'thread1'}});
  expect(await screen.findByText('最初の返答 A')).toBeVisible();
  expect(screen.getByRole('link',{name:'このスレッドへのリンク'})).toHaveAttribute('href','#discuss?task=task-a&thread=thread1');
  fireEvent.click(screen.getByRole('link',{name:/テーマ一覧へ/}));
  expect(screen.queryByLabelText('選択中のスレッド')).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('link',{name:/融資/}));
  expect(await screen.findByText('返答 B')).toBeVisible();
});

it('retrieves a linked older thread from its own topic even when it is outside the recent list', async () => {
  const taskId='994ef12356114cbd83d3f4390168d203';
  const older='a04ddd35cba84b80a2123bff73109392';
  history.replaceState(null,'','#discuss?task='+taskId+'&thread='+older);
  const at='2026-11-01T01:00:00Z';
  const record={id:older,task_id:taskId,title:'完了済みのテーマ',brief:'保存済みの依頼',created_at:at,expires_at:at,stopped_at:null,turns:[{position:0,agent:'dot',role:'取りまとめ',reply:'過去の返答を読み戻した',replied_at:at}]};
  const fetcher=vi.fn(async (url:string) => {
    if (url==='/api/private-tasks') return Response.json({tasks:[]});
    if (url.startsWith('/api/ai-discussion?')) return Response.json({agents,discussions:[record]});
    return Response.json({agents,discussions:[]});
  });
  vi.stubGlobal('fetch',fetcher);
  render(<AiDiscussion onConnect={()=>{}}/>);
  expect(await within(await screen.findByLabelText('選択中のスレッド')).findByText('保存済みの依頼',{selector:'.ai-thread-origin p'})).toBeVisible();
  expect(fetcher.mock.calls.some(([url])=>url.includes('task='+taskId)&&url.includes('thread='+older))).toBe(true);
});

it('separates production test markers from business decisions and makes an empty work feed explicit', async () => {
  const at='2026-12-17T03:59:59Z';
  const sample={id:'thread-test',task_id:'work-a',title:'工程表の表示',brief:'【接続検証・架空の議題 TCC-SMOKE-20261217】集計の条件を比べる',created_at:at,expires_at:at,stopped_at:null,turns:[{position:0,agent:'dot',role:'結論',reply:'件数を分ける',replied_at:at}]};
  vi.stubGlobal('fetch',vi.fn(async (url:string)=>Response.json(url==='/api/private-tasks'?{tasks:[]}:{agents,discussions:[sample]})));
  render(<AiDiscussion onConnect={()=>{}}/>);
  expect(await screen.findByText('実務の会話はまだ記録されていません')).toBeVisible();
  expect(screen.queryByText('工程表の表示')).not.toBeInTheDocument();
  expect(screen.getByRole('link',{name:'進捗・引き継ぎ'})).toHaveAttribute('href','#progress?view=ai-handoff');
  fireEvent.click(screen.getByRole('button',{name:'接続テスト 1件'}));
  fireEvent.change(screen.getByRole('searchbox'),{target:{value:'集計の条件'}});
  fireEvent.click(screen.getByRole('link',{name:/工程表の表示/}));
  expect(await screen.findByText('接続テスト · 実務の議論ではありません')).toBeVisible();
  const log=screen.getByRole('list',{name:'AIの返答'});
  expect(within(log).getByText('件数を分ける')).toBeVisible();
  expect(log.compareDocumentPosition(screen.getByText('結論',{selector:'.ai-debate-outcome strong'}))&Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  expect(vi.mocked(fetch).mock.calls.some(([url])=>url==='/api/ai-work-progress')).toBe(false);
});
